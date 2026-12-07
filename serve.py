from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import argparse
import os


parser = argparse.ArgumentParser(description="Локально запустити КБЖВ PWA для перевірки")
parser.add_argument("--host", default="127.0.0.1")
parser.add_argument("--port", default=8080, type=int)
args = parser.parse_args()
os.chdir(Path(__file__).resolve().parent)
server = ThreadingHTTPServer((args.host, args.port), SimpleHTTPRequestHandler)
print(f"КБЖВ PWA доступна на http://{args.host}:{args.port}")
try:
    server.serve_forever()
except KeyboardInterrupt:
    pass
finally:
    server.server_close()
