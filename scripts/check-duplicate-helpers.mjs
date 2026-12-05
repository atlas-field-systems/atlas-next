// Fails when functions in different files have the same body up to identifier names.
// Export one copy from a shared module (for example shared/record.ts) and import it.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const minBodyLength = 60;

function namedFunctionBody(node) {
  if (ts.isFunctionDeclaration(node) && node.name && node.body) return { label: node.name.text, body: node.body };
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer
    && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))) {
    return { label: node.name.text, body: node.initializer.body };
  }
  return undefined;
}

export function functionShapes(file, text) {
  const kind = file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const shapes = [];
  const visit = node => {
    const found = namedFunctionBody(node);
    if (found && found.body.getText().length >= minBodyLength) {
      const ids = new Map();
      const tokens = [];
      const walk = child => {
        if (ts.isIdentifier(child)) {
          if (!ids.has(child.text)) ids.set(child.text, ids.size);
          tokens.push('#' + ids.get(child.text));
        } else if (child.getChildCount() === 0) tokens.push(child.getText());
        child.forEachChild(walk);
      };
      walk(found.body);
      shapes.push({ file, label: found.label, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, shape: tokens.join(' ') });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return shapes;
}

export function duplicateProblems(shapes) {
  return [...Map.groupBy(shapes, shape => shape.shape).values()]
    .filter(group => new Set(group.map(item => item.file)).size > 1)
    .map(group => 'Same function body in ' + group.map(item => item.file + ':' + item.line + ' ' + item.label).join(', ')
      + '. Export one copy from a shared module (shared/ for code used by more than one package) and import it.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = execFileSync('git', ['ls-files', '-z', '*.ts', '*.tsx', '*.mjs'], { encoding: 'utf8' }).split('\0')
    .filter(name => name && !name.includes('vendor/') && !name.endsWith('.d.ts') && !/\.(test|spec)\./.test(name));
  const problems = duplicateProblems(files.flatMap(name => functionShapes(name, readFileSync(name, 'utf8'))));
  for (const problem of problems) console.error(problem);
  process.exitCode = problems.length ? 1 : 0;
}
