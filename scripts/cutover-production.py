#!/usr/bin/env python3
"""Guarded one-time cutover. Old code and Supabase remain intact for pre-write rollback."""
import argparse,datetime,json,os,pathlib,subprocess,time,urllib.request,urllib.error,urllib.parse,uuid

SOURCE=pathlib.Path('/var/www/onlinecourse_wibesite')
PRIVATE=pathlib.Path('/root/.materials-migration')
RELEASE=pathlib.Path('/opt/materials-production/releases/20261210-postgres-v2')
CONFIG=PRIVATE/'production.server.json'
TABLES=['course_catalog','courses','materials','events','event_students','access_logs','student_sessions']

class Cutover:
    def __init__(self):
        self.identifier=datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')+'-'+uuid.uuid4().hex[:8]
        self.log=PRIVATE/('cutover-'+self.identifier+'.log')
        self.report={'id':self.identifier,'phase':'preflight','writes_opened':False,'original_stopped':False}
        self.settings=json.loads(CONFIG.read_text())
        runtime=json.loads(pathlib.Path('/opt/materials-runtime/selected-runtime.json').read_text())
        self.node=str(pathlib.Path(runtime['root'])/'bin/node')
        if not runtime['root'].startswith('/opt/materials-runtime/node-v24.') or self.settings.get('APP_ENV')!='production' or urllib.parse.urlsplit(self.settings.get('DATABASE_URL','')).path!='/db_materials':
            raise RuntimeError('Unexpected runtime or production target')
    def run(self,label,command,timeout=180,cwd=RELEASE):
        result=subprocess.run(command,cwd=cwd,text=True,capture_output=True,timeout=timeout)
        fd=os.open(self.log,os.O_WRONLY|os.O_CREAT|os.O_APPEND,0o600)
        with os.fdopen(fd,'a') as handle:
            handle.write(label+'\n'+result.stdout+'\n'+result.stderr+'\n')
        if result.returncode: raise RuntimeError(label+' failed; see private server log')
        return result.stdout.strip()
    def pm2(self): return json.loads(self.run('Read process states',['pm2','jlist']))
    def sql(self,query):
        return self.run('Read production database',['runuser','-u','postgres','--','psql','-XAt','-v','ON_ERROR_STOP=1','-d','db_materials','-c',query])
    def request(self,port,path,cookie=None,payload=None):
        headers={'Content-Type':'application/json'}
        if cookie: headers['Cookie']=cookie
        body=json.dumps(payload).encode() if payload is not None else None
        request=urllib.request.Request('http://127.0.0.1:'+str(port)+path,headers=headers,data=body)
        try:
            with urllib.request.urlopen(request,timeout=8) as response:
                data=response.read()
                return response.status,response.headers,data
        except urllib.error.HTTPError as error:
            return error.code,error.headers,error.read()
    def health(self,port,maintenance):
        last=None
        for _ in range(40):
            try:
                status,_,body=self.request(port,'/api/admin/environment',self.cookie)
                health=json.loads(body) if status==200 else {}
                if status==200 and health.get('mode')=='postgres' and health.get('environment')=='production' and health.get('database')=='db_materials': break
                last='Unexpected authenticated health response'
            except (OSError,ValueError): last='Application not ready'
            time.sleep(0.5)
        else: raise RuntimeError(last or 'Application health check failed')
        if self.request(port,'/api/admin/environment')[0]!=401: raise RuntimeError('Health endpoint authentication failed')
        expected=503 if maintenance else 401
        if self.request(port,'/api/student/me')[0]!=expected: raise RuntimeError('Maintenance/student access guard failed')
        if maintenance and self.request(port,'/api/admin/courses',payload={})[0]!=503: raise RuntimeError('Maintenance write guard failed')
        if self.request(port,'/')[0]!=200: raise RuntimeError('Student page failed')
        return health
    def save_settings(self,port,maintenance):
        self.settings.update(PORT=str(port),MAINTENANCE_MODE='1' if maintenance else '0')
        temporary=CONFIG.with_suffix('.next.json')
        fd=os.open(temporary,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
        with os.fdopen(fd,'w') as handle: json.dump(self.settings,handle)
        os.replace(temporary,CONFIG)
    def restart_target(self):
        self.run('Restart isolated production application',['pm2','startOrRestart',str(RELEASE/'deploy/production.config.js'),'--only','materials-prod','--update-env'])
    def preflight(self):
        apps=self.pm2()
        source=next((app for app in apps if app['name']=='onlinecourse'),None)
        sicert=next((app for app in apps if app['name']=='sicert'),None)
        target=next((app for app in apps if app['name']=='materials-prod'),None)
        if not source or source['pm2_env']['status']!='online' or source['pm2_env']['pm_cwd']!=str(SOURCE): raise RuntimeError('Original source application is not running at expected path')
        if not sicert or sicert['pm2_env']['status']!='online': raise RuntimeError('SiCert baseline is unhealthy')
        if not target or target['pm2_env']['status']!='online' or target['pm2_env']['pm_cwd']!=str(RELEASE): raise RuntimeError('Production standby is not running at expected path')
        if self.settings.get('PORT')!='3003' or self.settings.get('MAINTENANCE_MODE')!='1': raise RuntimeError('Production standby must be private and write-paused')
        self.sicert_pid=sicert['pid'];self.sicert_restarts=sicert['pm2_env']['restart_time']
        names=['ebook.'+table for table in TABLES]+['library.textbooks','library.versions','library.files','library.version_files']
        if any(int(self.sql('select count(*) from '+table)) for table in names): raise RuntimeError('Production target is not empty')
        source_env={}
        for line in (PRIVATE/'source.export.env').read_text().splitlines():
            if '=' in line:
                key,value=line.split('=',1);source_env[key]=value
        query=urllib.parse.urlencode({'select':'manual_status,starts_at,ends_at'})
        request=urllib.request.Request(source_env['NEXT_PUBLIC_SUPABASE_URL'].rstrip('/')+'/rest/v1/events?'+query,headers={'apikey':source_env['SUPABASE_SERVICE_ROLE_KEY'],'Authorization':'Bearer '+source_env['SUPABASE_SERVICE_ROLE_KEY']})
        with urllib.request.urlopen(request,timeout=30) as response: events=json.load(response)
        now=datetime.datetime.now(datetime.timezone.utc)
        active=sum(event['manual_status']=='active' and datetime.datetime.fromisoformat(event['starts_at'].replace('Z','+00:00'))<=now<=datetime.datetime.fromisoformat(event['ends_at'].replace('Z','+00:00')) for event in events)
        if active: raise RuntimeError('An active course exists; a user-selected maintenance window is required')
        status,headers,_=self.request(3000,'/api/admin/login',payload={'password':self.settings['ADMIN_PASSWORD']})
        cookie=headers.get('Set-Cookie','').split(';',1)[0]
        if status!=200 or not cookie.startswith('course_session='): raise RuntimeError('Original admin credentials did not authenticate')
        self.cookie=cookie
        self.health(3003,True)
        if not (RELEASE/'.next/BUILD_ID').is_file(): raise RuntimeError('Production build is missing')
        self.report.update(preflight_passed=True,active_source_courses=active,existing_admin_and_session_compatible=True,sicert_pid=self.sicert_pid)
        print(json.dumps(self.report),flush=True)
    def verify_sicert(self):
        app=next(item for item in self.pm2() if item['name']=='sicert')
        if app['pid']!=self.sicert_pid or app['pm2_env']['restart_time']!=self.sicert_restarts or app['pm2_env']['status']!='online': raise RuntimeError('SiCert process changed during cutover')
    def execute(self):
        snapshot=pathlib.Path('/var/backups/materials/baseline')/('supabase-production-'+self.identifier+'.json')
        try:
            self.report['phase']='source_paused'
            self.report['original_stopped']=True
            self.run('Pause original Book only',['pm2','stop','onlinecourse'])
            self.run('Export paused source and verify PDF copies',['python3',str(RELEASE/'scripts/export-supabase.py'),'--source-env',str(PRIVATE/'source.export.env'),'--source-uploads',str(SOURCE/'private_uploads'),'--destination-uploads','/var/lib/materials/production/private_uploads','--recovery-uploads','/var/lib/materials/test/private_uploads/reading','--recovery-manifest',str(PRIVATE/'legacy-pdf-recovery.json'),'--output',str(snapshot),'--writes-paused'],timeout=420)
            importer=[self.node,str(RELEASE/'scripts/run-with-env.mjs'),'--env',str(PRIVATE/'production.owner.env'),'--',str(RELEASE/'scripts/import-snapshot.mjs'),'--snapshot',str(snapshot),'--confirm-production','db_materials']
            imported=json.loads(self.run('Import latest paused snapshot',importer))
            self.run('Verify all production fields and files',importer+['--verify-only'])
            self.report.update(phase='import_verified',counts=imported['counts'],verified_pdf_files=imported['verified_pdf_files'],source_snapshot=str(snapshot))
            self.save_settings(3000,True)
            self.restart_target()
            self.health(3000,True)
            backup=json.loads(self.run('Backup and restore-check new production',['python3',str(RELEASE/'scripts/backup-materials.py'),'--environment','production','--restore-check'],timeout=420))
            self.report.update(backup=backup,phase='ready_to_open')
            self.verify_sicert()
            # After this point even a transient restart can expose writes: never automatically return to the old source.
            self.report['writes_opened']=True
            self.save_settings(3000,False)
            self.restart_target()
            self.health(3000,False)
            status,_,data=self.request(3000,'/api/admin/courses',self.cookie)
            result=json.loads(data) if status==200 else {}
            if len(result.get('courses',[]))!=imported['counts']['courses'] or sum(len(course.get('materials',[])) for course in result['courses'])!=imported['counts']['materials']: raise RuntimeError('Production course/chapter counts differ from import')
            self.verify_sicert()
            self.run('Persist process state',['pm2','save'])
            (PRIVATE/'production-active.flag').write_text(self.identifier+'\n')
            self.report.update(phase='complete',production_health_passed=True,sicert_unchanged=True)
        except BaseException:
            if self.report['writes_opened']:
                self.report['phase']='needs_repair_writes_may_exist'
                try:
                    self.save_settings(3000,True);self.restart_target()
                    self.run('Persist paused production state',['pm2','save'])
                except Exception: pass
            elif self.report['original_stopped']:
                self.report['phase']='rolled_back_before_open'
                self.run('Stop paused new application',['pm2','stop','materials-prod'])
                self.run('Restore original Book',['pm2','start','onlinecourse'])
                self.run('Persist original production state',['pm2','save'])
            raise
        finally:
            output=PRIVATE/('cutover-'+self.identifier+'.json')
            fd=os.open(output,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
            with os.fdopen(fd,'w') as handle: json.dump(self.report,handle,indent=2)
            print(json.dumps(self.report),flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--execute',action='store_true');args=parser.parse_args()
    operation=Cutover()
    try:
        operation.preflight()
        if args.execute: operation.execute()
    except Exception as error:
        print(json.dumps({'cutover_failed':True,'phase':operation.report['phase'],'error_type':type(error).__name__,'message':str(error) if isinstance(error,RuntimeError) else 'See private server log','private_log':str(operation.log)}),flush=True)
        raise SystemExit(1)
