// Turns raw interpreter / compiler errors into plain-language explanations.
// The original error text is always kept and shown alongside.
import type { FriendlyError } from '../../src/shared/types';

interface Rule { test: RegExp; title: string; explain: (m: RegExpMatchArray) => string; suggest?: (m: RegExpMatchArray) => string }

const PY: Rule[] = [
  { test: /IndentationError: expected an indented block/, title: 'Missing indentation', explain: () => 'Python expected the line after a colon (:) to be indented. Lines inside an if, for, while, def or class block must be indented by the same amount — usually 4 spaces.', suggest: () => 'Indent the line(s) that belong inside the block.' },
  { test: /IndentationError: unexpected indent/, title: 'Unexpected indentation', explain: () => 'This line is indented, but it is not inside a block. Python uses indentation to group code, so extra spaces at the start of a line change its meaning.', suggest: () => 'Remove the spaces at the start of the line, or check the line above ends with a colon.' },
  { test: /IndentationError: unindent does not match/, title: 'Inconsistent indentation', explain: () => 'The indentation of this line does not line up with any earlier block. Mixing tabs and spaces, or using 3 spaces in one place and 4 in another, causes this.' },
  { test: /TabError/, title: 'Tabs mixed with spaces', explain: () => 'The block mixes tab characters and spaces. Use spaces only (the editor inserts 4 spaces when you press Tab).' },
  { test: /SyntaxError: unterminated string literal|SyntaxError: EOL while scanning/, title: 'Unfinished string', explain: () => 'A string was opened with a quote but never closed on the same line.', suggest: () => 'Add the matching closing quote (" or \').' },
  { test: /SyntaxError: '\(' was never closed|SyntaxError: unexpected EOF/, title: 'Unclosed bracket', explain: () => 'An opening bracket ( [ or { has no matching closing bracket. Python reached the end of the file still waiting for it.' },
  { test: /SyntaxError: expected ':'/, title: 'Missing colon', explain: () => 'Lines that start a block — if, elif, else, for, while, def, class, try — must end with a colon (:).' },
  { test: /SyntaxError: invalid syntax\. Perhaps you forgot a comma\?/, title: 'Missing comma?', explain: () => 'Python found two values next to each other with nothing between them. Inside a list, call or tuple, separate items with commas.' },
  { test: /SyntaxError: cannot assign to|SyntaxError: invalid syntax. Maybe you meant '==' /, title: 'Assignment where a comparison was expected', explain: () => 'A single = stores a value in a variable. To compare two values, use == .' },
  { test: /SyntaxError: Missing parentheses in call to 'print'/, title: 'print needs parentheses', explain: () => 'In Python 3, print is a function, so it needs brackets: print("hello").' },
  { test: /SyntaxError/, title: 'Syntax error', explain: () => 'Python could not understand the structure of this line. Check for missing colons, brackets, quotes or commas — the real problem is often on the line just before the one highlighted.' },
  { test: /NameError: name '(\w+)' is not defined/, title: 'Unknown name', explain: (m) => `Python doesn't know anything called "${m[1]}". Either it hasn't been created yet, it's spelled differently (names are case-sensitive), or it's a string that is missing its quotes.`, suggest: (m) => `Check the spelling of ${m[1]}, make sure it's assigned before this line, or put quotes around it if it's meant to be text.` },
  { test: /TypeError: can only concatenate str \(not "(\w+)"\) to str/, title: 'Joining text and a number', explain: (m) => `You used + to join a string with a ${m[1]}. Python won't convert automatically.`, suggest: () => 'Convert with str(value), or use an f-string: f"Total: {value}".' },
  { test: /TypeError: unsupported operand type\(s\) for ([^:]+): '(\w+)' and '(\w+)'/, title: 'Incompatible types', explain: (m) => `The ${m[1].trim()} operator can't combine a ${m[2]} and a ${m[3]}. Values read with input() are always strings — convert them with int() or float() before doing maths.` },
  { test: /TypeError: (\w+)\(\) missing (\d+) required positional argument/, title: 'Missing argument', explain: (m) => `The function ${m[1]}() needs more arguments than were passed in. Count the parameters in its def line and compare with the call.` },
  { test: /TypeError: (\w+)\(\) takes (\d+) positional arguments? but (\d+) (?:were|was) given/, title: 'Too many arguments', explain: (m) => `${m[1]}() accepts ${m[2]} argument(s) but received ${m[3]}. (Methods count self automatically.)` },
  { test: /TypeError: '(\w+)' object is not callable/, title: 'Calling something that is not a function', explain: (m) => `You put brackets () after a ${m[1]} value as if it were a function. This often happens when a variable has the same name as a built-in function, like list or str.` },
  { test: /TypeError: '(\w+)' object is not subscriptable/, title: 'Indexing a value that has no items', explain: (m) => `Square brackets [ ] were used on a ${m[1]}, which doesn't contain items you can index.` },
  { test: /TypeError/, title: 'Type error', explain: () => 'An operation was used on a type of value that does not support it. Check what type each value really is — print(type(x)) can help.' },
  { test: /ValueError: invalid literal for int\(\) with base 10: '(.*)'/, title: 'Text is not a whole number', explain: (m) => `int() was given "${m[1]}", which isn't a whole number. Decimal numbers need float(), and blank input gives an empty string.` },
  { test: /ValueError/, title: 'Invalid value', explain: () => 'A function received a value of the right type but an unsuitable value (for example int("abc")).' },
  { test: /IndexError: (?:list|string|tuple) index out of range/, title: 'Index out of range', explain: () => 'You asked for a position that does not exist. Indexes start at 0, so the last item of a list of length n is at index n - 1.' },
  { test: /KeyError: (.*)/, title: 'Missing dictionary key', explain: (m) => `The dictionary has no key ${m[1]}. Keys are matched exactly (including case). Use .get(key) to supply a default, or check with "if key in d".` },
  { test: /AttributeError: '(\w+)' object has no attribute '(\w+)'/, title: 'Unknown attribute or method', explain: (m) => `A ${m[1]} value has no attribute called "${m[2]}". Check the spelling, or that the value is the type you expect.` },
  { test: /ZeroDivisionError/, title: 'Division by zero', explain: () => 'A number was divided by zero, which is undefined. Check the divisor before dividing.' },
  { test: /RecursionError/, title: 'Too much recursion', explain: () => 'A function kept calling itself without reaching a stopping point (a base case).' },
  { test: /ModuleNotFoundError: No module named '([\w.]+)'/, title: 'Module not found', explain: (m) => `Python couldn't find a module called "${m[1]}". It may be misspelled, or it's a third-party package that isn't installed. CODERA lessons only use the standard library.` },
  { test: /FileNotFoundError: .*No such file or directory: '(.*)'/, title: 'File not found', explain: (m) => `There's no file called "${m[1]}" in the workspace. File names are relative to the folder your program runs in.` },
  { test: /EOFError/, title: 'No more input', explain: () => 'The program called input() but there was no more input to read. In a check, this means your program asks for more values than the exercise provides.' },
  { test: /UnboundLocalError/, title: 'Variable used before assignment', explain: () => 'A variable is assigned somewhere inside the function, so Python treats it as local — but it was read before being given a value. Use a parameter, or assign it first.' },
];

const JS: Rule[] = [
  { test: /ReferenceError: (\w+) is not defined/, title: 'Unknown name', explain: (m) => `JavaScript can't find anything called "${m[1]}". It may be misspelled (names are case-sensitive), declared later, declared inside a different block, or a string missing its quotes.` },
  { test: /ReferenceError: Cannot access '(\w+)' before initialization/, title: 'Used before declaration', explain: (m) => `"${m[1]}" is declared with let or const further down. Variables declared with let/const can't be used before the line that declares them.` },
  { test: /TypeError: Assignment to constant variable/, title: 'Changing a const', explain: () => 'A variable declared with const cannot be reassigned. Use let if the value needs to change.' },
  { test: /TypeError: Cannot read propert(?:y|ies) of (undefined|null)(?: \(reading '(\w+)'\))?/, title: `Reading a property of ${'undefined/null'}`, explain: (m) => `You tried to read ${m[2] ? `".${m[2]}"` : 'a property'} from a value that is ${m[1]}. The object you expected isn't there — check the variable earlier in the code, or use optional chaining (?.).` },
  { test: /TypeError: (\S+) is not a function/, title: 'Not a function', explain: (m) => `${m[1]} is being called with () but it isn't a function. Check the spelling of the method name and the type of the value.` },
  { test: /TypeError: (\S+) is not iterable/, title: 'Not iterable', explain: (m) => `${m[1]} was used in a for...of loop or spread (...), but it isn't an array, string or other iterable.` },
  { test: /SyntaxError: Unexpected end of input/, title: 'Unclosed bracket', explain: () => 'The code ended while JavaScript was still waiting for a closing } ) or ]. Check that every opening bracket has a matching close.' },
  { test: /SyntaxError: Unexpected token '?(.+?)'?$/m, title: 'Unexpected symbol', explain: (m) => `JavaScript didn't expect "${m[1]}" here. A missing comma, bracket or quote just before it is the usual cause.` },
  { test: /SyntaxError: Identifier '(\w+)' has already been declared/, title: 'Declared twice', explain: (m) => `"${m[1]}" is declared more than once in the same scope. Declare it once with let/const, then assign without the keyword.` },
  { test: /SyntaxError: Invalid or unexpected token/, title: 'Invalid character', explain: () => 'There is a character JavaScript cannot read — often an unclosed string or a "smart quote" pasted from a document.' },
  { test: /SyntaxError: missing \) after argument list/, title: 'Missing )', explain: () => 'A function call is missing its closing bracket, or two arguments are missing a comma between them.' },
  { test: /SyntaxError/, title: 'Syntax error', explain: () => 'JavaScript could not understand the structure of this code. Check brackets, quotes and commas near the highlighted line.' },
  { test: /RangeError: Maximum call stack size exceeded/, title: 'Too much recursion', explain: () => 'A function kept calling itself without reaching a stopping condition.' },
  { test: /RangeError/, title: 'Value out of range', explain: () => 'A value was outside the range that an operation accepts.' },
  { test: /more input than this check provides/, title: 'No more input', explain: () => 'The program asked for input with prompt() more times than this check provides.' },
];

const TS: Rule[] = [
  { test: /TS2322: Type '(.+)' is not assignable to type '(.+)'/, title: 'Type mismatch', explain: (m) => `A value of type ${m[1]} is being stored where ${m[2]} is required. TypeScript checks these before your code runs.` },
  { test: /TS2345: Argument of type '(.+)' is not assignable to parameter of type '(.+)'/, title: 'Wrong argument type', explain: (m) => `A function expects ${m[2]} but received ${m[1]}.` },
  { test: /TS2304: Cannot find name '(\w+)'/, title: 'Unknown name', explain: (m) => `TypeScript doesn't know "${m[1]}". It may be misspelled or not declared yet.` },
  { test: /TS2339: Property '(\w+)' does not exist on type '(.+)'/, title: 'Unknown property', explain: (m) => `The type ${m[2]} has no property "${m[1]}". Check spelling, or add the property to the type/interface.` },
  { test: /TS7006: Parameter '(\w+)' implicitly has an 'any' type/, title: 'Parameter needs a type', explain: (m) => `In strict mode every parameter needs a type annotation — write ${m[1]}: number (or the type it should be).` },
  { test: /TS2531|TS2532|TS18047|TS18048: (.+)/, title: 'Possibly null or undefined', explain: () => 'This value might be null or undefined. Check it first (if (x) {...}) or provide a default with ??.' },
  { test: /TS2741: Property '(\w+)' is missing/, title: 'Missing property', explain: (m) => `The object is missing the required property "${m[1]}".` },
  { test: /TS2554: Expected (\d+) arguments?, but got (\d+)/, title: 'Wrong number of arguments', explain: (m) => `The function takes ${m[1]} argument(s) but was called with ${m[2]}.` },
  { test: /TS2367: This comparison appears to be unintentional/, title: 'Comparison can never be true', explain: () => 'The two values being compared have types that never overlap, so the comparison is always false.' },
  { test: /TS1005: '(.)' expected/, title: 'Missing symbol', explain: (m) => `TypeScript expected a "${m[1]}" here.` },
  { test: /TS\d+/, title: 'Type error', explain: () => 'TypeScript found a problem while checking types. Read the original message below — it names the types involved.' },
];

export function explainError(language: string, text: string): FriendlyError | null {
  if (!text) return null;
  const rules = language === 'python' ? PY : language === 'typescript' ? [...TS, ...JS] : JS;
  for (const r of rules) {
    const m = text.match(r.test);
    if (m) {
      const fe: FriendlyError = { title: r.title, explanation: r.explain(m) };
      if (r.suggest) fe.suggestion = r.suggest(m);
      const loc = language === 'python'
        ? [...text.matchAll(/File "(?:.*[\\/])?([^"\\/]+)", line (\d+)/g)].filter(x => !x[1].startsWith('<') && x[1] !== 'py_check.py').pop()
        : text.match(/([\w.-]+\.(?:js|ts)):(\d+)/);
      if (loc) { fe.file = loc[1]; fe.line = Number(loc[2]); }
      return fe;
    }
  }
  return null;
}
