#!/usr/bin/env python3
"""Create isolated materials databases without changing existing application databases."""
import argparse, datetime, json, os, pathlib, re, secrets, subprocess

TARGETS = {
    'test': ('db_materials_test', 'materials_test_owner', 'ebook_test'),
    'production': ('db_materials', 'materials_prod_owner', 'ebook_prod'),
}

def identifier(value):
    if not re.fullmatch(r'[a-z][a-z0-9_]*', value):
        raise ValueError('Unexpected SQL identifier')
    return '"' + value + '"'

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--create', action='store_true', required=True)
    parser.parse_args()
    private = pathlib.Path('/root/.materials-migration')
    private.mkdir(mode=0o700, exist_ok=True)
    os.chmod(private, 0o700)
    credential_path = private / 'credentials.json'
    existed = credential_path.exists()
    credentials = json.loads(credential_path.read_text()) if existed else {
        environment: {'owner_password': secrets.token_hex(32), 'app_password': secrets.token_hex(32)}
        for environment in TARGETS
    }
    if not existed:
        descriptor = os.open(credential_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(descriptor, 'w') as handle:
            json.dump(credentials, handle)
    passwords = [value for data in credentials.values() for value in data.values()]
    def psql(sql, database='postgres'):
        process = subprocess.run(['runuser','-u','postgres','--','psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-d',database],
            input=sql, text=True, capture_output=True, timeout=45)
        if process.returncode:
            message = process.stderr
            for password in passwords:
                message = message.replace(password, '[REDACTED]')
            raise RuntimeError(message[:1800])
        return process.stdout.strip()
    backup_root = pathlib.Path('/var/backups/materials/baseline')
    backup_root.mkdir(parents=True, mode=0o700, exist_ok=True)
    if not existed:
        snapshot = subprocess.run(['runuser','-u','postgres','--','pg_dumpall','--globals-only'],capture_output=True,check=True)
        name = 'postgres-globals-' + datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '.sql'
        backup = backup_root / name
        descriptor = os.open(backup, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(descriptor, 'wb') as handle:
            handle.write(snapshot.stdout)
    base = pathlib.Path(__file__).resolve().parent.parent
    psql((base / 'database/roles.sql').read_text())
    reports = []
    for environment, (database, owner, app) in TARGETS.items():
        for role, password_key in [(owner, 'owner_password'), (app, 'app_password')]:
            found = psql("select count(*) from pg_roles where rolname='" + role + "';") == '1'
            if found and not existed:
                raise RuntimeError('Role already exists without matching credential record: ' + role)
            if not found:
                password = credentials[environment][password_key]
                psql('create role ' + identifier(role) + " login nosuperuser nocreatedb nocreaterole noreplication nobypassrls connection limit 10 password '" + password + "';")
            dangerous = psql("select count(*) from pg_roles where rolname='" + role + "' and (rolsuper or rolcreatedb or rolcreaterole or rolbypassrls);")
            if dangerous != '0':
                raise RuntimeError('Role has unexpected elevated privileges: ' + role)
        psql('grant ebook_app to ' + identifier(app) + '; grant ebook_app,materials_print_app to ' + identifier(owner) + ';')
        existing_owner = psql("select pg_get_userbyid(datdba) from pg_database where datname='" + database + "';")
        if existing_owner and existing_owner != owner:
            raise RuntimeError('Database has unexpected owner: ' + database)
        if not existing_owner:
            psql('create database ' + identifier(database) + ' owner ' + identifier(owner) + " encoding 'UTF8' template template0;")
        psql('revoke all on database ' + identifier(database) + ' from public; grant connect on database ' + identifier(database) + ' to ' + identifier(owner) + ',' + identifier(app) + ';')
        psql('set role ' + identifier(owner) + ';\n' + (base / 'database/schema.sql').read_text(), database)
        uploads = pathlib.Path('/var/lib/materials') / environment / 'private_uploads'
        for directory in [uploads, uploads / 'reading', uploads / 'print']:
            directory.mkdir(parents=True, mode=0o750, exist_ok=True)
        for label, role, password_key in [('app', app, 'app_password'), ('owner', owner, 'owner_password')]:
            filename = private / (environment + '.' + label + '.env')
            body = 'APP_ENV=' + environment + '\nDATA_STORE_MODE=postgres\nDATABASE_URL=postgresql://' + role + ':' + credentials[environment][password_key] + '@127.0.0.1:5432/' + database + '\nPRIVATE_UPLOAD_ROOT=' + str(uploads) + '\n'
            descriptor = os.open(filename, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(descriptor, 'w') as handle:
                handle.write(body)
            os.chmod(filename, 0o600)
        reports.append({'environment': environment, 'database': database, 'application_role': app, 'owner': owner})
    print(json.dumps({'status': 'ready', 'databases': reports, 'credentials_saved_server_side': True}))

if __name__ == '__main__':
    main()
