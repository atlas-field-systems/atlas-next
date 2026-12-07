// Caps function length at 80 lines. Functions that were already longer when the cap landed are listed
// in function-length-allowlist.json with their length then. They must not grow (error). When they
// shrink, lint warns to lower the number, or to remove the entry once the function fits under 80.
// A missing allowlist name is an error. Warnings do not fail `eslint .` (do not add --max-warnings 0).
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

function collect(context) {
  const file = relative(context.cwd, context.filename).split('\\').join('/');
  const allowed = context.options[0]?.[file] ?? {};
  const longest = new Map();
  const overLimit = [];
  return {
    allowed, longest, overLimit,
    check(node) {
      const lines = node.loc.end.line - node.loc.start.line + 1;
      const name = functionName(node, context.sourceCode);
      if (allowed[name] === undefined) {
        if (lines > maxLines) overLimit.push({ node, name, lines });
      } else if (lines > (longest.get(name)?.lines ?? 0)) longest.set(name, { node, lines });
    }
  };
}

function createRule(kind) {
  return {
    meta: { type: 'suggestion', schema: [{ type: 'object' }] },
    create(context) {
      const { allowed, longest, overLimit, check } = collect(context);
      return {
        FunctionDeclaration: check, FunctionExpression: check, ArrowFunctionExpression: check,
        'Program:exit'(program) {
          if (kind === 'limit') {
            for (const { node, name, lines } of overLimit) {
              context.report({ node, message: `${name} is ${lines} lines; the limit is ${maxLines}. ${fix}` });
            }
            for (const [name, limit] of Object.entries(allowed)) {
              const found = longest.get(name);
              if (!found) {
                context.report({ node: program, message:
                  `scripts/function-length-allowlist.json lists ${name} in this file, but no function has that name. Remove the entry.` });
              } else if (found.lines > limit) {
                context.report({ node: found.node, message:
                  `${name} grew to ${found.lines} lines; scripts/function-length-allowlist.json holds it at ${limit}. ${fix}` });
              }
            }
          } else {
            for (const [name, limit] of Object.entries(allowed)) {
              const found = longest.get(name);
              if (!found || found.lines >= limit) continue;
              context.report({ node: found.node, message: `${name} shrank to ${found.lines} lines. `
                + (found.lines <= maxLines
                  ? 'Remove its entry from scripts/function-length-allowlist.json; it fits the limit now.'
                  : `Lower its entry in scripts/function-length-allowlist.json to ${found.lines}.`) });
            }
          }
        }
      };
    }
  };
}

export default {
  rules: {
    'max-function-lines': createRule('limit'),
    'max-function-lines-shrink': createRule('shrink')
  }
};
