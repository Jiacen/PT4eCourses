#!/usr/bin/env python3
"""Backup one materials database and its immutable private files; optionally restore-test it."""
import argparse,datetime,hashlib,json,os,pathlib,re,subprocess,tarfile,uuid

DATABASES={'test':'db_materials_test','production':'db_materials'}
COUNT_SQL="select json_build_object('course_catalog',(select count(*) from ebook.course_catalog),'courses',(select count(*) from ebook.courses),'materials',(select count(*) from ebook.materials),'events',(select count(*) from ebook.events),'event_students',(select count(*) from ebook.event_students),'access_logs',(select count(*) from ebook.access_logs),'student_sessions',(select count(*) from ebook.student_sessions),'library_files',(select count(*) from library.files),'library_versions',(select count(*) from library.versions),'library_textbooks',(select count(*) from library.textbooks),'library_links',(select count(*) from library.version_files))"

def psql(database,sql):
    process=subprocess.run(['runuser','-u','postgres','--','psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-d',database],input=sql,text=True,capture_output=True,timeout=60)
    if process.returncode: raise RuntimeError('Database operation failed: '+process.stderr[:500])
    return process.stdout.strip()

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--environment',choices=DATABASES,required=True)
    parser.add_argument('--restore-check',action='store_true')
    parser.add_argument('--prune-old-logs',action='store_true')
    args=parser.parse_args()
    database=DATABASES[args.environment]
    marker=json.loads(psql(database,"select json_build_object('environment',environment,'database',current_database()) from ebook.platform_state where singleton"))
    if marker!={'environment':args.environment,'database':database}: raise RuntimeError('Environment marker mismatch')
    if args.prune_old_logs:
        psql(database,"delete from ebook.access_logs where created_at < now() - interval '90 days'")
    identifier=datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')+'-'+uuid.uuid4().hex[:8]
    directory=pathlib.Path('/var/backups/materials')/args.environment/identifier
    directory.mkdir(parents=True,mode=0o700,exist_ok=False)
    before=json.loads(psql(database,COUNT_SQL))
    dump=directory/'database.dump'
    with open(dump,'xb') as output:
        subprocess.run(['runuser','-u','postgres','--','pg_dump','--format=custom','--dbname',database],stdout=output,stderr=subprocess.PIPE,check=True,timeout=180)
    os.chmod(dump,0o600)
    upload_root=pathlib.Path('/var/lib/materials')/args.environment/'private_uploads'
    archive_path=directory/'private_uploads.tar.gz'
    with tarfile.open(archive_path,'w:gz',dereference=False) as archive:
        archive.add(upload_root,arcname='private_uploads')
    os.chmod(archive_path,0o600)
    after=json.loads(psql(database,COUNT_SQL))
    report={'environment':args.environment,'backup_directory':str(directory),'database_bytes':dump.stat().st_size,'pdf_archive_bytes':archive_path.stat().st_size,'source_counts_unchanged':before==after,'restore_checked':False}
    if args.restore_check:
        temporary='db_materials_restorecheck_'+uuid.uuid4().hex[:12]
        if not re.fullmatch(r'db_materials_restorecheck_[a-f0-9]{12}',temporary): raise RuntimeError('Unsafe restore-check database name')
        created=False
        try:
            psql('postgres','create database "'+temporary+'" template template0')
            created=True
            psql('postgres','revoke all on database "'+temporary+'" from public')
            with open(dump, 'rb') as input_file:
                subprocess.run(['runuser','-u','postgres','--','pg_restore','--no-owner','--no-privileges','--exit-on-error','--dbname',temporary],stdin=input_file,capture_output=True,check=True,timeout=180)
            restored=json.loads(psql(temporary,COUNT_SQL))
            if before==after and restored!=before: raise RuntimeError('Restored row counts differ from source')
            files=json.loads(psql(temporary,"select coalesce(json_agg(json_build_object('key',storage_key,'sha256',sha256,'size',byte_size)),'[]'::json) from library.files"))
            with tarfile.open(archive_path,'r:gz') as archive:
                for item in files:
                    stream=archive.extractfile('private_uploads/'+item['key'])
                    if stream is None: raise RuntimeError('Backup is missing a referenced private file')
                    digest=hashlib.sha256();size=0
                    for chunk in iter(lambda:stream.read(1024*1024),b''):
                        digest.update(chunk);size+=len(chunk)
                    if digest.hexdigest()!=item['sha256'] or size!=item['size']: raise RuntimeError('Backup PDF hash mismatch')
            report.update(restore_checked=True,restored_counts=restored,verified_asset_files=len(files))
        finally:
            if created: psql('postgres','drop database "'+temporary+'"')
    (directory/'manifest.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
    os.chmod(directory/'manifest.json',0o600)
    print(json.dumps(report,ensure_ascii=False))

if __name__=='__main__': main()
