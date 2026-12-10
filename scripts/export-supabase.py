#!/usr/bin/env python3
"""Read-only export of the seven ebook business tables plus a private PDF manifest."""
import argparse, datetime, hashlib, json, os, pathlib, shutil, urllib.parse, urllib.request

TABLES = ['course_catalog','courses','materials','events','event_students','access_logs','student_sessions']

def read_env(filename):
    result = {}
    for line in pathlib.Path(filename).read_text().splitlines():
        line = line.strip()
        if line and not line.startswith('#') and '=' in line:
            key, value = line.split('=', 1)
            result[key.strip()] = value.strip().strip('\"\'')
    return result

def digest_file(filename):
    digest = hashlib.sha256()
    with open(filename, 'rb') as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()

def main():
    parser = argparse.ArgumentParser()
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--source-env')
    source.add_argument('--input-snapshot')
    parser.add_argument('--source-uploads', required=True)
    parser.add_argument('--destination-uploads', required=True)
    parser.add_argument('--output', required=True)
    parser.add_argument('--recovery-uploads')
    parser.add_argument('--recovery-manifest')
    parser.add_argument('--writes-paused', action='store_true')
    args = parser.parse_args()
    source_env = read_env(args.source_env) if args.source_env else {}
    url = source_env.get('NEXT_PUBLIC_SUPABASE_URL', '').rstrip('/')
    key = source_env.get('SUPABASE_SERVICE_ROLE_KEY', '')
    if not args.input_snapshot and (not url.startswith('https://') or not key):
        raise RuntimeError('Source Supabase configuration is missing')
    source_root = pathlib.Path(args.source_uploads).resolve()
    destination_root = pathlib.Path(args.destination_uploads).resolve()
    if source_root == destination_root or source_root in destination_root.parents or destination_root in source_root.parents:
        raise RuntimeError('Source and destination PDF roots must be separate')
    exported_at = datetime.datetime.now(datetime.timezone.utc).isoformat()
    tables = {}
    input_snapshot = None
    if args.input_snapshot:
        input_snapshot = json.loads(pathlib.Path(args.input_snapshot).read_text())
        if input_snapshot.get('format_version') != 1:
            raise RuntimeError('Unsupported snapshot format')
        tables = input_snapshot['tables']
        exported_at = input_snapshot['exported_at']
        if any(not isinstance(tables.get(table), list) for table in TABLES):
            raise RuntimeError('Snapshot is missing a business table')
    else:
        for table in TABLES:
            rows = []
            while True:
                order = 'code' if table == 'course_catalog' else 'id'
                parameters = urllib.parse.urlencode({'select':'*','order':order+'.asc','offset':len(rows),'limit':1000})
                request = urllib.request.Request(url+'/rest/v1/'+table+'?'+parameters,
                    headers={'apikey':key,'Authorization':'Bearer '+key,'Accept':'application/json'})
                try:
                    with urllib.request.urlopen(request, timeout=45) as response:
                        batch = json.load(response)
                except Exception as exc:
                    raise RuntimeError('Read-only source export failed for ' + table + ' (' + type(exc).__name__ + ')') from None
                if not isinstance(batch, list):
                    raise RuntimeError('Unexpected source response for ' + table)
                rows.extend(batch)
                if len(batch) < 1000:
                    break
            tables[table] = rows

    recovery_root = pathlib.Path(args.recovery_uploads).resolve() if args.recovery_uploads else None
    recovery = {}
    if args.recovery_manifest:
        if not recovery_root:
            raise RuntimeError('Recovery manifest requires an explicit private recovery directory')
        recovery = {item['material_id']: item for item in json.loads(pathlib.Path(args.recovery_manifest).read_text())}
    files = {}
    copied = set()
    recovered = set()
    for material in tables['materials']:
        raw_path = str(material['file_path'])
        candidate = pathlib.Path(raw_path)
        if not candidate.is_absolute():
            candidate = source_root / raw_path
        candidate = candidate.resolve()
        recovered_locally = False
        if source_root not in candidate.parents or not candidate.is_file():
            approved = recovery.get(material['id'])
            leaf = raw_path.replace('\\', '/').split('/')[-1]
            if not recovery_root or not approved or approved['file_name'] != leaf:
                raise RuntimeError('A referenced PDF is missing or outside the source private directory')
            candidate = (recovery_root / leaf).resolve()
            if recovery_root not in candidate.parents or not candidate.is_file():
                raise RuntimeError('An approved recovery PDF is missing or outside the recovery directory')
            if digest_file(candidate) != approved['sha256'] or candidate.stat().st_size != approved['byte_size']:
                raise RuntimeError('Recovery PDF does not match the local original manifest')
            recovered_locally = True
            recovered.add(candidate.name)
        with open(candidate, 'rb') as handle:
            if b'%PDF-' not in handle.read(1024):
                raise RuntimeError('A referenced material is not a PDF')
        storage_key = 'reading/' + candidate.name
        if '/' in candidate.name or '\\' in candidate.name:
            raise RuntimeError('Invalid PDF filename')
        sha256 = digest_file(candidate)
        target = destination_root / storage_key
        target.parent.mkdir(parents=True, mode=0o750, exist_ok=True)
        if target.exists():
            if digest_file(target) != sha256:
                raise RuntimeError('Destination PDF exists with different content')
        else:
            shutil.copy2(candidate, target)
        if digest_file(target) != sha256:
            raise RuntimeError('PDF copy verification failed')
        files[material['id']] = {'storage_key':storage_key,'sha256':sha256,'byte_size':candidate.stat().st_size,'page_count':None,'recovered_from_local':recovered_locally}
        copied.add(storage_key)
    snapshot = {'format_version':1,'exported_at':exported_at,'source_host':input_snapshot.get('source_host') if input_snapshot else urllib.parse.urlsplit(url).hostname,
        'consistency':'writes_paused' if args.writes_paused else input_snapshot.get('consistency', 'database_snapshot') if input_snapshot else 'test_copy_live_source', 'tables':tables,'files':files}
    output = pathlib.Path(args.output)
    output.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
    descriptor = os.open(output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, 'w') as handle:
        json.dump(snapshot, handle, ensure_ascii=False)
    print(json.dumps({'snapshot_written':True,'consistency':snapshot['consistency'],'counts':{table:len(rows) for table,rows in tables.items()},'verified_pdf_files':len(copied),'recovered_local_pdf_files':len(recovered)},ensure_ascii=False))

if __name__ == '__main__':
    main()
