#!/usr/bin/env python3
"""Daily private backup; restore-check weekly, retain only 90 days of database access logs."""
import argparse,datetime,fcntl,json,pathlib,subprocess
from zoneinfo import ZoneInfo

ROOT=pathlib.Path('/root/.materials-migration')
SCRIPT=pathlib.Path('/opt/materials-migration/scripts/backup-materials.py')

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--check',action='store_true');args=parser.parse_args()
    if not (ROOT/'production-active.flag').is_file(): raise RuntimeError('Production activation marker is missing')
    result=subprocess.run(['runuser','-u','postgres','--','psql','-XAt','-v','ON_ERROR_STOP=1','-d','db_materials','-c',"select environment || ':' || current_database() from ebook.platform_state where singleton"],text=True,capture_output=True,check=True)
    if result.stdout.strip()!='production:db_materials': raise RuntimeError('Production database environment mismatch')
    if args.check:
        print(json.dumps({'scheduled_backup_preflight_passed':True,'database':'db_materials','timezone':'Asia/Shanghai','daily_at':'03:45','restore_check':'Sunday','logs_retained_days':90}));return
    with open(ROOT/'scheduled-backup.lock','a') as lock:
        try: fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError: raise RuntimeError('A scheduled backup is already running')
        command=['python3',str(SCRIPT),'--environment','production']
        if datetime.datetime.now(ZoneInfo('Asia/Shanghai')).weekday()==6: command.append('--restore-check')
        backup=subprocess.run(command,text=True,capture_output=True,check=True,timeout=600)
        print(backup.stdout.strip(),flush=True)
        # Take a complete backup before applying the existing 90-day access-log retention rule.
        query="begin; do $$ begin if not exists(select 1 from ebook.platform_state where singleton and environment='production') then raise exception 'Environment mismatch'; end if; end $$; with removed as (delete from ebook.access_logs where created_at < now() - interval '90 days' returning 1) select count(*) from removed; commit;"
        cleanup=subprocess.run(['runuser','-u','postgres','--','psql','-XAt','-v','ON_ERROR_STOP=1','-d','db_materials','-c',query],text=True,capture_output=True,check=True,timeout=60)
        count=next((int(line) for line in cleanup.stdout.splitlines() if line.isdigit()),None)
        if count is None: raise RuntimeError('Access-log retention result was not returned')
        print(json.dumps({'expired_access_logs_removed':count,'pdf_files_deleted':0}),flush=True)

if __name__=='__main__': main()
