// Web Worker: nạp Pyodide và chạy code Python
let py = null, inputs = [], inputIdx = 0;
const post = (type, data) => self.postMessage({ type, data });

// Python: thay input() để đọc từ ô "Dữ liệu nhập", và chạy code với traceback gọn
const SETUP = String.raw`
import builtins, sys, traceback
def _input(prompt=""):
    sys.stdout.write(str(prompt))
    v = _next_input()
    if v is None:
        raise EOFError("Hết dữ liệu nhập: code gọi input() nhiều hơn số dòng trong ô 'Dữ liệu nhập'.")
    sys.stdout.write(v + "\n")
    return v
builtins.input = _input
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
    except BaseException:
        t, v, tb = sys.exc_info()
        sys.stderr.write("".join(traceback.format_exception(t, v, tb.tb_next)))
    finally:
        sys.stdout.flush()
        sys.stderr.flush()
`;

async function init(version) {
  try {
    const base = 'https://cdn.jsdelivr.net/pyodide/v' + version + '/full/';
    importScripts(base + 'pyodide.js');
    py = await loadPyodide({ indexURL: base });
    py.setStdout({ batched: s => post('out', s + '\n') });
    py.setStderr({ batched: s => post('err', s + '\n') });
    py.globals.set('_next_input', () => (inputIdx < inputs.length ? inputs[inputIdx++] : undefined));
    py.runPython(SETUP);
    post('ready');
  } catch (e) {
    post('fail', String((e && e.message) || e).slice(0, 120));
  }
}

async function run(code, stdin) {
  inputs = stdin ? stdin.replace(/\n$/, '').split('\n') : [];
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

// Kiểm tra cú pháp để gạch đỏ (bỏ qua khi đang chạy code)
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
  else if (data.type === 'check') check(data.code, data.id);
  else if (data.type === 'run') await run(data.code, data.stdin);
};
