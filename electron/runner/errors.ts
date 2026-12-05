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

// ---------- Compiled and scripting languages ----------
type TRule = Rule & { langs?: string[] };
const T: TRule[] = [
  // Compile errors shared by C-family compilers
  { langs: ['c', 'cpp'], test: /error: expected ';'/, title: 'Missing semicolon', explain: () => 'Statements in C and C++ end with a semicolon. The compiler reached the next line without finding one — the missing ; is usually at the end of the line before the one highlighted.' },
  { langs: ['c', 'cpp'], test: /error: use of undeclared identifier '(\w+)'/, title: 'Unknown name', explain: (m) => `The compiler doesn't know anything called "${m[1]}". It may be misspelled (names are case-sensitive), declared later, declared inside a different block, or missing an #include.` },
  { langs: ['c', 'cpp'], test: /error: call to undeclared function '(\w+)'|implicit declaration of function '(\w+)'/, title: 'Function used before it is declared', explain: (m) => `"${m[1] || m[2]}" is called before the compiler has seen it. Declare or define the function above the code that calls it, or include the header that declares it.` },
  { langs: ['c', 'cpp'], test: /error: expected '\}'|error: expected '\)'|error: expected ']'/, title: 'Unclosed bracket', explain: () => 'An opening bracket has no matching closing bracket. Check that every {, ( and [ is closed.' },
  { langs: ['c', 'cpp'], test: /error: (?:incompatible|cannot initialize|no viable conversion)/, title: 'Type mismatch', explain: () => 'A value of one type is being used where a different type is required. Check the types of the variable and the value you assign or pass.' },
  { langs: ['cpp'], test: /error: no member named '(\w+)' in '([^']+)'/, title: 'No such member', explain: (m) => `${m[2]} has no member called "${m[1]}". Check the spelling, or whether you included the right header.` },
  { langs: ['c', 'cpp'], test: /undefined reference to `?(\w+)|undefined symbol: (\w+)/, title: 'Function declared but never defined', explain: (m) => `The linker couldn't find the body of "${m[1] || m[2]}". It's declared (or called) but never written, or written with a different name or parameter list.` },
  // Java & Kotlin
  { langs: ['java'], test: /error: cannot find symbol[\s\S]*?symbol:\s+(?:variable|method|class) (\w+)/, title: 'Unknown name', explain: (m) => `Java doesn't know anything called "${m[1]}". Check the spelling (names are case-sensitive), that it's declared before use and in scope, and that you've imported its class.` },
  { langs: ['java'], test: /error: ';' expected/, title: 'Missing semicolon', explain: () => 'Each Java statement ends with a semicolon. Add ; at the end of the line highlighted (or the one above).' },
  { langs: ['java'], test: /error: incompatible types: (.+)/, title: 'Incompatible types', explain: (m) => `Java won't convert between these types automatically: ${m[1]}. Convert explicitly (for example Integer.parseInt(text)) or change the variable's type.` },
  { langs: ['java'], test: /error: missing return statement/, title: 'Missing return', explain: () => 'This method promises to return a value, but some path through it ends without a return statement.' },
  { langs: ['java'], test: /error: class (\w+) is public, should be declared in a file named/, title: 'Class name and file name differ', explain: (m) => `A public class must live in a file with the same name: ${m[1]}.java.` },
  { langs: ['java', 'kotlin'], test: /Exception in thread "main" java\.lang\.(\w+Exception)(?:: (.*))?/, title: 'Runtime exception', explain: (m) => `Your program crashed with ${m[1]}${m[2] ? `: ${m[2]}` : ''}. ${m[1] === 'NullPointerException' ? 'Something was null when you used it.' : m[1] === 'ArrayIndexOutOfBoundsException' || m[1] === 'IndexOutOfBoundsException' ? 'You used a position that does not exist — indexes run from 0 to length − 1.' : m[1] === 'NumberFormatException' ? 'Text that is not a number was converted to a number.' : m[1] === 'ArithmeticException' ? 'Division by zero with whole numbers.' : 'Read the message and the line it points to.'}` },
  { langs: ['kotlin'], test: /error: unresolved reference:? '?(\w+)'?/, title: 'Unknown name', explain: (m) => `Kotlin doesn't know anything called "${m[1]}". Check the spelling and that it's declared before use.` },
  { langs: ['kotlin'], test: /error: [\w ]*type mismatch[:]?(.*)/i, title: 'Type mismatch', explain: (m) => `A value has a different type from the one expected${m[1] ? `:${m[1]}` : ''}. Convert it (toInt(), toString()…) or change the declared type.` },
  { langs: ['kotlin'], test: /error: val cannot be reassigned/, title: 'Changing a val', explain: () => 'A val can only be assigned once. Use var if the value needs to change.' },
  // C#
  { langs: ['csharp'], test: /error CS0103: The name '(\w+)' does not exist/, title: 'Unknown name', explain: (m) => `C# doesn't know anything called "${m[1]}". Check the spelling (case matters) and that it's declared in this scope.` },
  { langs: ['csharp'], test: /error CS1002: ; expected/, title: 'Missing semicolon', explain: () => 'C# statements end with a semicolon.' },
  { langs: ['csharp'], test: /error CS0029: Cannot implicitly convert type '([^']+)' to '([^']+)'/, title: 'Incompatible types', explain: (m) => `A ${m[1]} can't be stored in a ${m[2]} automatically. Convert it, e.g. int.Parse(text) or value.ToString().` },
  { langs: ['csharp'], test: /error CS0161: '([^']+)': not all code paths return a value/, title: 'Missing return', explain: (m) => `${m[1]} must return a value on every path.` },
  { langs: ['csharp'], test: /Unhandled exception\. System\.(\w+Exception): (.*)/, title: 'Runtime exception', explain: (m) => `Your program crashed with ${m[1]}: ${m[2]}` },
  // Go
  { langs: ['go'], test: /undefined: (\w+)/, title: 'Unknown name', explain: (m) => `Go doesn't know anything called "${m[1]}". Check the spelling — and remember that exported names from packages start with a capital letter (fmt.Println).` },
  { langs: ['go'], test: /declared and not used: (\w+)|(\w+) declared and not used/, title: 'Unused variable', explain: (m) => `Go refuses to compile when a variable ("${m[1] || m[2]}") is declared but never used. Use it, or remove it (or assign it to _).` },
  { langs: ['go'], test: /"(\S+)" imported and not used/, title: 'Unused import', explain: (m) => `The package "${m[1]}" is imported but never used. Go treats this as an error — remove the import.` },
  { langs: ['go'], test: /cannot use (.+) as (\S+) value/, title: 'Type mismatch', explain: (m) => `${m[1]} can't be used as a ${m[2]}. Go never converts types automatically — convert explicitly, e.g. float64(n) or strconv.Itoa(n).` },
  { langs: ['go'], test: /missing return/, title: 'Missing return', explain: () => 'This function declares a result type but can finish without a return statement.' },
  { langs: ['go'], test: /panic: runtime error: index out of range \[(\d+)\] with length (\d+)/, title: 'Index out of range', explain: (m) => `Index ${m[1]} was used on a slice of length ${m[2]}. Valid indexes are 0 to ${Number(m[2]) - 1}.` },
  { langs: ['go'], test: /panic: (.*)/, title: 'Program panicked', explain: (m) => `Your program stopped with a panic: ${m[1]}` },
  // Rust
  { langs: ['rust'], test: /error\[E0425\]: cannot find value `(\w+)`/, title: 'Unknown name', explain: (m) => `Rust doesn't know any value called "${m[1]}" here. Check the spelling and that it's declared in this scope.` },
  { langs: ['rust'], test: /error\[E0384\]: cannot assign twice to immutable variable `(\w+)`/, title: 'Changing an immutable variable', explain: (m) => `Variables are immutable by default. Declare it with let mut ${m[1]} if it needs to change.` },
  { langs: ['rust'], test: /error\[E0308\]: mismatched types/, title: 'Mismatched types', explain: () => 'A value has a different type from the one expected. Read the "expected … found …" lines in the message below.' },
  { langs: ['rust'], test: /error\[E0382\]: (?:borrow|use) of moved value: `(\w+)`/, title: 'Value used after it was moved', explain: (m) => `"${m[1]}" was moved (its ownership passed somewhere else) and then used again. Borrow it with & instead, or .clone() it if you really need two copies.` },
  { langs: ['rust'], test: /error\[E0502\]|error\[E0499\]/, title: 'Borrowing conflict', explain: () => 'A value is borrowed in a way that conflicts with another borrow — you can have many & borrows or one &mut borrow at a time, not both.' },
  { langs: ['rust'], test: /error: expected `;`/, title: 'Missing semicolon', explain: () => 'Rust statements end with a semicolon.' },
  { langs: ['rust'], test: /panicked at[\s\S]*?\n(.*)/, title: 'Program panicked', explain: (m) => `Your program stopped with a panic: ${m[1].trim()}` },
  // Dart
  { langs: ['dart'], test: /Error: Undefined name '(\w+)'|Error: The getter '(\w+)' isn't defined/, title: 'Unknown name', explain: (m) => `Dart doesn't know anything called "${m[1] || m[2]}". Check the spelling and that it's declared before use.` },
  { langs: ['dart'], test: /Error: Expected ';' after this/, title: 'Missing semicolon', explain: () => 'Dart statements end with a semicolon.' },
  { langs: ['dart'], test: /Error: A value of type '([^']+)' can't be assigned to a variable of type '([^']+)'/, title: 'Incompatible types', explain: (m) => `A ${m[1]} can't be stored in a ${m[2]}. Convert it (int.parse, toString()…) or change the type.` },
  { langs: ['dart'], test: /Null check operator used on a null value|Unhandled exception:\n(.*)/, title: 'Runtime error', explain: (m) => `Your program crashed${m[1] ? `: ${m[1]}` : ' — a value was null where one was needed.'}` },
  // Scripting languages
  { langs: ['ruby'], test: /undefined local variable or method '?`?(\w+)'/, title: 'Unknown name', explain: (m) => `Ruby doesn't know a variable or method called "${m[1]}". Check the spelling and that it's assigned before this line.` },
  { langs: ['ruby'], test: /undefined method '?`?(\w+)'? for (?:an instance of )?(\w+)|undefined method '?`?(\w+)'? for nil/, title: 'No such method', explain: (m) => m[3] ? `"${m[3]}" was called on nil — a variable that has no value. Check where it was supposed to be set.` : `${m[2]} values don't have a method called "${m[1]}".` },
  { langs: ['ruby'], test: /no implicit conversion of (\w+) into (\w+)|(\w+) can't be coerced into (\w+)/, title: 'Mixing types', explain: (m) => `Ruby won't combine a ${m[1] || m[3]} with a ${m[2] || m[4]} automatically. Convert with to_s, to_i or to_f, or use interpolation: "#{value}".` },
  { langs: ['ruby'], test: /syntax error/, title: 'Syntax error', explain: () => 'Ruby could not understand the structure of the code. Check that every if, def, do, while and class has a matching end.' },
  { langs: ['php'], test: /Parse error: syntax error, unexpected (.+?) in/, title: 'Syntax error', explain: (m) => `PHP found ${m[1]} where it didn't expect it. Often the line before is missing a semicolon or a closing bracket.` },
  { langs: ['php'], test: /Undefined variable \$(\w+)/, title: 'Undefined variable', explain: (m) => `$${m[1]} is used before it's assigned. Check the spelling (variable names are case-sensitive) and that it's set first. Remember that functions can't see variables from outside unless they're passed in.` },
  { langs: ['php'], test: /Call to undefined function (\w+)\(\)/, title: 'Unknown function', explain: (m) => `PHP doesn't know a function called ${m[1]}(). Check the spelling, and that it is defined.` },
  { langs: ['php'], test: /Uncaught (\w+(?:Error|Exception)): (.*?) in /, title: 'Uncaught error', explain: (m) => `Your program stopped with ${m[1]}: ${m[2]}` },
  { langs: ['lua'], test: /attempt to call a nil value \((?:global|local|field|method) '(\w+)'\)/, title: 'Calling something that does not exist', explain: (m) => `"${m[1]}" is nil, so it can't be called as a function. Check the spelling and that the function is defined before this line.` },
  { langs: ['lua'], test: /attempt to perform arithmetic on a (\w+) value(?: \((?:global|local|field) '(\w+)'\))?/, title: 'Arithmetic on the wrong type', explain: (m) => `Maths was done with a ${m[1]} value${m[2] ? ` ("${m[2]}")` : ''}. Often a variable is nil because it was never set, or text needs tonumber().` },
  { langs: ['lua'], test: /attempt to concatenate a (\w+) value(?: \((?:global|local|field) '(\w+)'\))?/, title: 'Joining text with the wrong type', explain: (m) => `.. was used with a ${m[1]} value${m[2] ? ` ("${m[2]}")` : ''}. Use tostring() for booleans and tables; a nil usually means the variable was never set.` },
  { langs: ['lua'], test: /attempt to index a nil value(?: \((?:global|local|field) '(\w+)'\))?/, title: 'Indexing nil', explain: (m) => `${m[1] ? `"${m[1]}"` : 'A value'} is nil, so you can't use . or [ ] on it. Check it was created as a table first.` },
  { langs: ['lua'], test: /'(end|then|do|=)' expected/, title: 'Missing keyword', explain: (m) => `Lua expected '${m[1]}' here. Every if needs then … end, every for/while needs do … end, and every function needs end.` },
  { langs: ['r'], test: /object '([\w.]+)' not found/, title: 'Unknown name', explain: (m) => `R doesn't know anything called "${m[1]}". Check the spelling (R is case-sensitive) and that it's assigned before this line.` },
  { langs: ['r'], test: /could not find function "([\w.]+)"/, title: 'Unknown function', explain: (m) => `R doesn't know a function called ${m[1]}(). Check the spelling, or define it before calling it.` },
  { langs: ['r'], test: /non-numeric argument to binary operator/, title: 'Maths on text', explain: () => 'A calculation used text instead of numbers. Convert with as.numeric() first.' },
  { langs: ['r'], test: /unexpected (.+?) in/, title: 'Syntax error', explain: (m) => `R found an unexpected ${m[1]}. Check brackets, commas and quotes on this line and the one before.` },
  { langs: ['powershell'], test: /The term '([^']+)' is not recognized/, title: 'Unknown command', explain: (m) => `PowerShell doesn't know a command or function called "${m[1]}". Check the spelling, and define functions before the line that calls them.` },
  { langs: ['powershell'], test: /Cannot convert value "([^"]*)" to type "([^"]+)"/, title: 'Conversion failed', explain: (m) => `"${m[1]}" can't be converted to ${m[2]}.` },
  { langs: ['powershell'], test: /Missing closing '\}'|Missing closing '\)'/, title: 'Unclosed bracket', explain: () => 'An opening bracket has no matching closing bracket.' },
  { langs: ['powershell'], test: /You cannot call a method on a null-valued expression/, title: 'Using a null value', explain: () => 'A method was called on $null — the variable was never set, or a command returned nothing.' },
];

const LOC: Record<string, RegExp> = {
  c: /([\w.-]+\.(?:c|h)):(\d+):\d+: (?:fatal )?error/, cpp: /([\w.-]+\.(?:cpp|cc|cxx|h|hpp)):(\d+):\d+: (?:fatal )?error/,
  java: /([\w.-]+\.java):(\d+): error/, kotlin: /([\w.-]+\.kt):(\d+):\d+: error|\(([\w.-]+\.kt):(\d+)\)/,
  csharp: /([\w.-]+\.cs)\((\d+),\d+\): error/, go: /([\w.-]+\.go):(\d+):\d+/, rust: /--> ([\w.-]+\.rs):(\d+):\d+/,
  dart: /([\w.-]+\.dart):(\d+):\d+/, ruby: /([\w.-]+\.rb):(\d+)/, php: /in (?:.*[\\/])?([\w.-]+\.php)(?: on line |:)(\d+)/,
  lua: /([\w.-]+\.lua):(\d+):/, r: /\(([\w.-]+\.R)#(\d+)\)|at ([\w.-]+\.R):(\d+)/i, powershell: /([\w.-]+\.ps1):(\d+)/,
};

/** Plain-language explanation for a compiler or runtime error from the toolchain languages. */
export function explainToolchainError(language: string, text: string, compile: boolean): FriendlyError | null {
  if (!text?.trim()) return null;
  const rule = T.find(r => (!r.langs || r.langs.includes(language)) && r.test.test(text));
  let fe: FriendlyError;
  if (rule) {
    const m = text.match(rule.test)!;
    fe = { title: rule.title, explanation: rule.explain(m) };
    if (rule.suggest) fe.suggestion = rule.suggest(m);
  } else {
    const firstErr = text.split('\n').find(l => /error|exception|panic/i.test(l))?.trim();
    fe = compile
      ? { title: "Your code didn't compile", explanation: firstErr ? `The compiler reported: ${firstErr.replace(/^.*?error(\[\w+\])?:\s*/i, '')}` : 'The compiler found a problem. Read the first error message below — later errors are often caused by the first one.' }
      : { title: 'Your program stopped with an error', explanation: firstErr ? firstErr : 'Read the error message below — it names the problem and usually the line.' };
  }
  const loc = LOC[language] && text.match(LOC[language]);
  if (loc) {
    const file = loc[1] ?? loc[3], line = loc[2] ?? loc[4];
    if (file && line && !/^(codera|CoderaTest|zz_codera)/i.test(file)) { fe.file = file; fe.line = Number(line); }
  }
  return fe;
}

/**
 * The message for an output check that didn't match. When the only difference is spacing or
 * capital letters, it says so (and where), instead of a plain "didn't match".
 */
export function outputMismatchMessage(expected: string, actual: string, stdin: string | undefined, language: string): string {
  const given = stdin ? `With input ${JSON.stringify(stdin.trim().split('\n'))}, ` : '';
  const prefix = given ? `${given}the` : 'The';
  const yours = given ? `${given}your` : 'Your';
  const lines = (s: string) => s.replace(/\r\n/g, '\n').trim().split('\n');
  const squash = (s: string) => lines(s).map(l => l.trim().replace(/\s+/g, ' ')).join('\n');
  const e = lines(expected), a = lines(actual);
  if (squash(expected) === squash(actual)) {
    const i = a.findIndex((l, k) => l !== (e[k] ?? ''));
    const line = a[i] ?? '';
    let where = i >= 0 ? ` Look at line ${i + 1} of your output` : '';
    if (/\S {2,}\S/.test(line) && !/\S {2,}\S/.test(e[i] ?? '')) where += `: it has two spaces in a row ("${line.trim()}")`;
    else if (/^\s/.test(line) !== /^\s/.test(e[i] ?? '')) where += ': the spaces at the start are different';
    let tip = '';
    if (language === 'python' && /\S {2,}\S/.test(line)) tip = ' Tip: print() already puts a space between the things you give it, so "Full boxes:", 8 prints "Full boxes: 8". Don’t end the text with a space as well, or use an f-string.';
    else if (/\S {2,}\S/.test(line)) tip = ' Check for an extra space at the end of a piece of text you join to a value.';
    return `So close! ${yours} output is right except for the spacing.${where}.${tip}`;
  }
  if (squash(expected).toLowerCase() === squash(actual).toLowerCase()) {
    return `So close! ${yours} output is right except for capital letters. Output has to match exactly, including upper and lower case.`;
  }
  return `${prefix} output didn't match${stdin ? '' : ' what was expected'}.`;
}
