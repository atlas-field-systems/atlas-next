// Caps function length at 80 lines. Functions that were already longer when the cap landed are listed
// in function-length-allowlist.json with their length then. They may shrink but not grow, and the
// list must be lowered when they shrink, so it only ratchets down.
import { relative } from 'node:path';

export const maxLines = 80;
const fix = 'Split it into named helpers or move a job into its own module.';

function functionName(node, sourceCode) {
  if (node.id) return node.id.name;
  const { parent } = node;
  if (parent.type === 'VariableDeclarator' || parent.type === 'AssignmentExpression') {
    return sourceCode.getText(parent.type === 'VariableDeclarator' ? parent.id : parent.left);
  }
  if (parent.type === 'Property' || parent.type === 'MethodDefinition' || parent.type === 'PropertyDefinition') {
    return sourceCode.getText(parent.key);
  }
  if (parent.type === 'CallExpression') return sourceCode.getText(parent.callee) + '(...)';
  return '<anonymous>';
}

export default {
  rules: {
    'max-function-lines': {
      meta: { type: 'suggestion', schema: [{ type: 'object' }] },
      create(context) {
        const file = relative(context.cwd, context.filename).split('\\').join('/');
        const allowed = context.options[0]?.[file] ?? {};
        // Allowlisted names are compared at the end, using the longest function with that name.
        const longest = new Map();
        const check = node => {
          const lines = node.loc.end.line - node.loc.start.line + 1;
          const name = functionName(node, context.sourceCode);
          if (allowed[name] === undefined) {
            if (lines > maxLines) context.report({ node, message: `${name} is ${lines} lines; the limit is ${maxLines}. ${fix}` });
          } else if (lines > (longest.get(name)?.lines ?? 0)) longest.set(name, { node, lines });
        };
        return {
          FunctionDeclaration: check, FunctionExpression: check, ArrowFunctionExpression: check,
          'Program:exit'(program) {
            for (const [name, limit] of Object.entries(allowed)) {
              const found = longest.get(name);
              if (!found) {
                context.report({ node: program, message:
                  `scripts/function-length-allowlist.json lists ${name} in this file, but no function has that name. Remove the entry.` });
              } else if (found.lines > limit) {
                context.report({ node: found.node, message:
                  `${name} grew to ${found.lines} lines; scripts/function-length-allowlist.json holds it at ${limit}. ${fix}` });
              } else if (found.lines < limit) {
                context.report({ node: found.node, message: `${name} shrank to ${found.lines} lines. `
                  + (found.lines <= maxLines ? 'Remove its entry from scripts/function-length-allowlist.json; it fits the limit now.'
                    : `Lower its entry in scripts/function-length-allowlist.json to ${found.lines}.`) });
              }
            }
          }
        };
      }
    }
  }
};
