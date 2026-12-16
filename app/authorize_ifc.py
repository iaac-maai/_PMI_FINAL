"""Records one person's authorization for this app to read the geometry of one IFC file. Run by AUTHORIZE_IFC.cmd; the server never calls it.
Adds the file's SHA-256 to RC9's own list. Programmes are a separate answer; they also need the engine contributors' permission. Changes no stored record."""
import hashlib, json, os, re, sys
from datetime import datetime, timezone
from pathlib import Path

HOLD = re.compile(r"m[aá]laga|angelo", re.I)  # MALAGA is on HOLD
MAX = 12 * 1024 * 1024

def stop(text):
    print("\nNOT AUTHORIZED: " + text); sys.exit(1)

def main(file, listing, ask=input):
    # RC14 (F01): the person declares first. Before the confirmation only the name, the extension and the size of the file are looked at;
    # its bytes are read, hashed and checked only after "YES".
    p = Path(file)
    if p.suffix.lower() != ".ifc" or not p.is_file(): stop("choose one .ifc file.")
    if HOLD.search(p.name): stop("MALAGA is on HOLD.")
    if p.stat().st_size > MAX: stop("the file is larger than 12 MiB, the limit of the geometry engine.")
    print("File:    %s   Size: %s bytes\nThe file has not been read. It is read only after you confirm.\n" % (p.name, format(p.stat().st_size, ",")))
    print("Names are typed declarations and are not independently verified.")
    who = ask("Your full name: ").strip(); basis = ask("Who owns this file, and why may the project use it? ").strip()
    if len(who) < 5 or " " not in who or len(basis) < 10: stop("a full name and a reason are needed. The file was not read.")
    if ask("Type YES to allow this app to read this file and its geometry: ").strip() != "YES": stop("not confirmed. The file was not read.")
    data = p.read_bytes(); text = data.decode("latin-1")
    if len(data) > MAX: stop("the file is larger than 12 MiB, the limit of the geometry engine.")
    schema = re.search(r"FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'", text)
    schema = schema.group(1).upper() if schema else "none"
    if schema not in ("IFC2X3", "IFC4"): stop("the schema is %s; only IFC2X3 and IFC4 can be compared." % schema)
    # Names inside STEP files may be escaped (\X2\00E1\X0\ is an accented a).
    if HOLD.search(re.sub(r"\\X2\\00[Ee]1\\X0\\|\\S\\a|\\X\\E1", "a", text)): stop("the file names MALAGA, which is on HOLD.")
    digest = hashlib.sha256(data).hexdigest(); path = Path(listing); doc = json.loads(path.read_text(encoding="utf-8"))
    print("Schema:  %s\nSHA-256: %s\n" % (schema, digest))
    known = next((a for a in doc["allowed"] if a["sha256"] == digest), None)
    if known and known.get("programmes") is True: print("Already authorized for geometry and programmes: " + p.name); return
    if known: print("Already authorized for geometry. You can now add the permission for programmes.\n")
    programmes = ask("Type PROGRAMMES to also allow programmes and hypothetical costs for it, or press Enter: ").strip() == "PROGRAMMES"
    if known and not programmes: print("\nNothing changed. Programmes and costs are not allowed for this file."); return
    if known: doc["allowed"].remove(known); basis += " (geometry: %s)" % known.get("authority", "earlier entry")
    doc["allowed"].append({"name": p.name, "sha256": digest, "programmes": programmes, "authority": "%s, %s: %s" % (who, datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"), basis)})
    tmp = path.with_suffix(".tmp"); tmp.write_text(json.dumps(doc, indent=2, ensure_ascii=False), encoding="utf-8"); os.replace(tmp, path)
    print("\nAUTHORIZED for geometry, comparison and information findings. " + ("Programmes allowed by the owner; they also need both engine contributors' permission on file." if programmes else "Programmes and costs are not allowed for this file."))

if __name__ == "__main__":
    if len(sys.argv) != 3: stop("drag one IFC file onto AUTHORIZE_IFC.cmd.")
    main(sys.argv[2], sys.argv[1])
