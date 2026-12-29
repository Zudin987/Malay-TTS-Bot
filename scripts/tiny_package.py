"""Load verified portable Tiny-TTS runtime files for the clean distribution."""
import hashlib
import json
import pathlib
import urllib.request
import zipfile

PIN = json.loads((pathlib.Path(__file__).with_name('tiny-runtime-sources.json')).read_text())
BASE = 'runtime/tinytts/'


def download(info, cache):
    dest = cache / info['sha256']
    if not dest.is_file():
        tmp = dest.with_suffix('.partial')
        try:
            with urllib.request.urlopen(info['url'], timeout=90) as response, tmp.open('wb') as out:
                total = 0
                while chunk := response.read(1024 * 1024):
                    total += len(chunk)
                    if total > 100 * 1024 * 1024:
                        raise ValueError('Tiny-TTS asset exceeds size limit')
                    out.write(chunk)
            if hashlib.sha256(tmp.read_bytes()).hexdigest() != info['sha256']:
                raise ValueError('Tiny-TTS asset checksum mismatch')
            tmp.replace(dest)
        finally:
            tmp.unlink(missing_ok=True)
    if hashlib.sha256(dest.read_bytes()).hexdigest() != info['sha256']:
        raise ValueError('Tiny-TTS cached asset checksum mismatch')
    return dest


def portable_files(cache):
    cache.mkdir(parents=True, exist_ok=True)
    files = {}
    def add(name, content):
        p = pathlib.PurePosixPath(name)
        if p.is_absolute() or '..' in p.parts or ':' in name or chr(92) in name or name in files:
            raise ValueError('Unsafe or duplicate Tiny-TTS runtime path')
        files[name] = content
    with zipfile.ZipFile(download(PIN['python'], cache)) as z:
        for entry in z.infolist():
            if not entry.is_dir():
                add(BASE + 'python/' + entry.filename, z.read(entry))
    # The embeddable distribution intentionally disables global site imports;
    # expose only its own checksum-pinned wheel directory.
    files[BASE + 'python/python312._pth'] = b'python312.zip\n.\nsite-packages\n'
    for info in PIN['wheels']:
        with zipfile.ZipFile(download(info, cache)) as z:
            for entry in z.infolist():
                if entry.is_dir():
                    continue
                if set(pathlib.PurePosixPath(entry.filename).parts) & {'test', 'tests'}:
                    continue
                if '.data/' in entry.filename:
                    raise ValueError('Wheel requires unsupported install-time relocation')
                add(BASE + 'python/site-packages/' + entry.filename, z.read(entry))
    for info in PIN['model']:
        add(BASE + 'model/' + info['file'], download(info, cache).read_bytes())
    return files
