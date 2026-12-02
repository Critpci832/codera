# CODERA Python check harness.
# Runs the learner's entry file with controlled stdin, captures what it prints,
# then (optionally) runs a test block against the program's namespace.
# The result is emitted on the real stdout after a marker line as JSON.
import builtins, io, json, os, sys, traceback

MARK = "\x1eCODERA_RESULT\x1e"
spec = json.load(open(sys.argv[1], encoding="utf-8"))
entry = os.path.abspath(spec["entry"])
workdir = os.path.dirname(entry)
sys.path.insert(0, workdir)
real_stdout = sys.stdout
user_modules_before = set(sys.modules)


def describe(exc, tb_list=None):
    tb = traceback.extract_tb(exc.__traceback__) if tb_list is None else tb_list
    line = None
    fname = None
    for fr in tb:
        if os.path.abspath(fr.filename).startswith(workdir):
            line, fname = fr.lineno, os.path.basename(fr.filename)
    if isinstance(exc, SyntaxError):
        line, fname = exc.lineno, os.path.basename(exc.filename or "main.py")
    text = "".join(traceback.format_exception(type(exc), exc, exc.__traceback__))
    # Hide harness frames from the learner.
    text = "\n".join(l for l in text.splitlines() if "py_check.py" not in l and "<frozen" not in l)
    return {"type": type(exc).__name__, "message": str(exc), "line": line, "file": fname, "traceback": text}


class FeedInput:
    """input() replacement: reads from the provided stdin, keeps prompts out of the checked output."""
    def __init__(self, data):
        self.lines = data.splitlines()
        self.prompts = []
    def __call__(self, prompt=""):
        self.prompts.append(str(prompt))
        if not self.lines:
            raise EOFError("The program asked for more input than this check provides.")
        return self.lines.pop(0)


def run_program(stdin=""):
    """Run the learner's program from scratch with the given input. Returns (stdout, namespace, error)."""
    for name in list(sys.modules):
        if name not in user_modules_before:
            mod = sys.modules.get(name)
            f = getattr(mod, "__file__", None) or ""
            if f and os.path.abspath(f).startswith(workdir):
                del sys.modules[name]
    buf = io.StringIO()
    feeder = FeedInput(stdin)
    old_input = builtins.input
    builtins.input = feeder
    sys.stdin = io.StringIO(stdin)
    sys.stdout = buf
    ns = {"__name__": "__main__", "__file__": entry, "__builtins__": builtins}
    err = None
    try:
        with open(entry, encoding="utf-8") as f:
            src = f.read()
        exec(compile(src, entry, "exec"), ns)
    except SystemExit:
        pass
    except BaseException as e:  # noqa: BLE001 - report everything to the learner
        err = describe(e)
    finally:
        sys.stdout = real_stdout
        builtins.input = old_input
    return buf.getvalue(), ns, err


def capture(fn, *args, **kwargs):
    """Call fn and return (result, printed_text)."""
    buf = io.StringIO()
    old = sys.stdout
    sys.stdout = buf
    try:
        result = fn(*args, **kwargs)
    finally:
        sys.stdout = old
    return result, buf.getvalue()


result = {}
stdout, ns, err = run_program(spec.get("stdin", ""))
result["stdout"] = stdout
result["error"] = err

test = spec.get("test")
if test is not None and err is None:
    tns = dict(ns)
    tns.update({
        "output": stdout,
        "lines": [l.rstrip() for l in stdout.strip().splitlines()],
        "run_program": lambda stdin="": run_program(stdin)[0],
        "run_namespace": lambda stdin="": run_program(stdin)[1],
        "capture": capture,
        "source": open(entry, encoding="utf-8").read(),
    })
    try:
        exec(compile(test, "<check>", "exec"), tns)
        result["test"] = {"passed": True}
    except AssertionError as e:
        result["test"] = {"passed": False, "message": str(e) or "A check did not pass."}
    except BaseException as e:  # learner's function raised while being tested
        d = describe(e)
        if d["file"] is None:
            # Error raised inside the check itself (e.g. missing function name)
            if isinstance(e, NameError):
                result["test"] = {"passed": False, "message": f"Couldn't find {str(e).split(chr(39))[1] if chr(39) in str(e) else 'a required name'} — check the spelling of your function or variable name."}
            else:
                result["test"] = {"passed": False, "message": f"{type(e).__name__}: {e}"}
        else:
            result["test"] = {"passed": False, "message": f"Your code raised {d['type']}: {d['message']}", "error": d}

sys.stdout = real_stdout
real_stdout.write("\n" + MARK + json.dumps(result) + "\n")
real_stdout.flush()
