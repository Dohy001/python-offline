// Web Worker: nạp Pyodide và chạy code Python
let py = null, inputs = [], inputIdx = 0;
const post = (type, data) => self.postMessage({ type, data });

// Python: thay input() và sys.stdin, chạy code với traceback gọn, kiểm tra cú pháp
const SETUP = String.raw`
import builtins, sys, traceback
def _input(prompt=""):
    sys.stdout.write(str(prompt))
    sys.stdout.flush()
    v = _next_input(str(prompt), True)
    if v is None:
        raise EOFError("Không nhận được dữ liệu nhập. Hãy tải lại trang rồi chạy lại, hoặc ghi dữ liệu vào ô 'Dữ liệu nhập'.")
    sys.stdout.write(v + "\n")
    return v
builtins.input = _input
class _Stdin:
    def readline(self, size=-1):
        v = _next_input("", True)
        return "" if v is None else v + "\n"
    def read(self, size=-1):
        out = []
        while True:
            v = _next_input("", False)
            if v is None:
                break
            out.append(v + "\n")
        return "".join(out)
    def readlines(self, hint=-1):
        return self.read().splitlines(True)
    def __iter__(self):
        return self
    def __next__(self):
        v = _next_input("", False)
        if v is None:
            raise StopIteration
        return v + "\n"
    def isatty(self):
        return False
sys.stdin = _Stdin()
def _check(src):
    try:
        compile(src, "<code>", "exec")
    except SyntaxError as e:
        return [e.lineno or 1, e.offset or 1, getattr(e, "end_lineno", None) or 0, getattr(e, "end_offset", None) or 0, e.msg or ""]
    except Exception as e:
        return [1, 1, 0, 0, str(e)]
    return None
def _run(src):
    try:
        exec(compile(src, "<code>", "exec"), {"__name__": "__main__"})
    except SystemExit:
        pass
    except BaseException as ex:
        t, v, tb = sys.exc_info()
        sys.stderr.write("".join(traceback.format_exception(t, v, tb.tb_next)))
        if isinstance(ex, ModuleNotFoundError):
            sys.stderr.write("Gợi ý: module '%s' không có sẵn. Có thể Pyodide không hỗ trợ gói này, hoặc cần có mạng để tải lần đầu.\n" % (ex.name,))
    finally:
        sys.stdout.flush()
        sys.stderr.flush()
`;

// Hỏi người dùng khi hết dữ liệu nhập sẵn: gửi yêu cầu XHR đồng bộ tới sw.js, sw.js giữ lại
// cho đến khi trang gửi chữ người dùng vừa nhập (không cần header đặc biệt)
function ask(prompt) {
  post('need', prompt);
  try {
    const x = new XMLHttpRequest();
    x.open('GET', '__input__?' + Date.now(), false);
    x.send();
    if (x.status === 200) return x.responseText;
  } catch (e) {}
  return undefined;
}

async function init(version) {
  try {
    const base = 'https://cdn.jsdelivr.net/pyodide/v' + version + '/full/';
    importScripts(base + 'pyodide.js');
    py = await loadPyodide({ indexURL: base });
    const mk = type => { const d = new TextDecoder(); return { write: b => { post(type, d.decode(b, { stream: true })); return b.length; } }; };
    py.setStdout(mk('out'));
    py.setStderr(mk('err'));
    py.globals.set('_next_input', (prompt, interactive) =>
      inputIdx < inputs.length ? inputs[inputIdx++] : (interactive ? ask(prompt) : undefined));
    py.runPython(SETUP);
    post('ready');
  } catch (e) {
    post('fail', String((e && e.message) || e).slice(0, 120));
  }
}

async function run(code, stdin) {
  inputs = stdin ? stdin.replace(/\r?\n$/, '').split(/\r?\n/) : [];
  inputIdx = 0;
  try {
    await py.loadPackagesFromImports(code, {
      messageCallback: m => post('pkg', m),
      errorCallback: m => post('err', m + '\n')
    });
    post('pkg', 'Đang chạy…');
    py.globals.get('_run')(code);
  } catch (e) {
    post('err', String((e && e.message) || e) + '\n');
  }
  post('done');
}

// Kiểm tra cú pháp để gạch đỏ
function check(code, id) {
  let e = null;
  try {
    const r = py.globals.get('_check')(code);
    if (r) { e = r.toJs(); r.destroy(); }
  } catch (err) {}
  post('check', { id, e });
}

self.onmessage = async ({ data }) => {
  if (data.type === 'init') await init(data.version);
  else if (data.type === 'run') await run(data.code, data.stdin);
  else if (data.type === 'check') check(data.code, data.id);
};
