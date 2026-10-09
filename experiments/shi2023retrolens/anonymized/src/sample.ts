export const SAMPLE_CODE = `def find_duplicates(paths):
    """Group files by content hash and report duplicates."""
    seen = {}
    duplicates = []
    for path in paths:
        if not os.path.isfile(path):
            print(f"skipping {path}")
            continue
        digest = hash_file(path)
        if digest in seen:
            duplicates.append((seen[digest], path))
        else:
            seen[digest] = path
    if duplicates:
        for original, copy in duplicates:
            print(f"{copy} duplicates {original}")
    else:
        print("no duplicates found")
    return duplicates


def hash_file(path, chunk_size=65536):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            chunk = f.read(chunk_size)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()
`;
