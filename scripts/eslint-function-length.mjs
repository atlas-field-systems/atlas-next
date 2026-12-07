const maxLines = 80;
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

function isMarker(token) {
  return (token?.type === 'Line' || token?.type === 'Block') && /^max-lines\b/.test(token.value.trimStart());
}

function precedingMarker(node, sourceCode) {
  const token = sourceCode.getTokenBefore(node, { includeComments: true });
  if (!isMarker(token)) return;
  if (node.loc.start.line === token.loc.end.line) return token;
  if (node.loc.start.line !== token.loc.end.line + 1) return;
  if (!sourceCode.lines[token.loc.start.line - 1].slice(0, token.loc.start.column).trim()) return token;
}

function declarationStart(node) {
  const { parent } = node;
  let declaration = node;
  if (parent.type === 'VariableDeclarator' && parent.init === node && parent.parent.declarations.length === 1) {
    declaration = parent.parent;
  } else if (parent.value === node &&
    ['Property', 'MethodDefinition', 'PropertyDefinition'].includes(parent.type)) {
    declaration = parent;
  }
  const enclosing = declaration.parent;
  return enclosing.declaration === declaration ? enclosing : declaration;
}

function classifyLength(lines, limit) {
  if (lines > limit) return 'growth';
  if (limit > maxLines && lines < limit) return 'shrink';
}

function reportLength(context, node, limit, kind) {
  const lines = node.loc.end.line - node.loc.start.line + 1;
  if (classifyLength(lines, limit) !== kind) return;
  const name = functionName(node, context.sourceCode);
  if (kind === 'shrink') {
    const update = lines <= maxLines ? 'Remove its max-lines marker.' : `Lower its marker to ${lines}.`;
    context.report({ node, message: `${name} shrank to ${lines} lines. ${update}` });
  } else {
    const exceeded = limit === maxLines ? `is ${lines} lines; the limit is` : `grew to ${lines} lines; its limit is`;
    context.report({ node, message: `${name} ${exceeded} ${limit}. ${fix}` });
  }
}

function createRule(kind) {
  return {
    meta: { type: 'suggestion', schema: [] },
    create(context) {
      const { sourceCode } = context;
      const attached = kind === 'growth' ? new Set() : undefined;
      function check(node) {
        const start = declarationStart(node);
        const marker = precedingMarker(node, sourceCode) ??
          (start !== node ? precedingMarker(start, sourceCode) : undefined);
        if (!marker) {
          reportLength(context, node, maxLines, kind);
          return;
        }

        attached?.add(marker);
        const limit = Number(/^max-lines:\s*(\d+)$/.exec(marker.value.trim())?.[1]);
        if (!Number.isSafeInteger(limit) || limit <= maxLines) {
          if (attached) context.report({ loc: marker.loc, message:
            `The max-lines marker needs a whole number greater than ${maxLines}.` });
          return;
        }
        reportLength(context, node, limit, kind);
      }

      const visitors = { FunctionDeclaration: check, FunctionExpression: check, ArrowFunctionExpression: check };
      if (attached) {
        visitors['Program:exit'] = () => {
          for (const comment of sourceCode.getAllComments()) {
            if (isMarker(comment) && !attached.has(comment)) {
              context.report({ loc: comment.loc, message: 'The max-lines marker must be attached to a function.' });
            }
          }
        };
      }
      return visitors;
    }
  };
}

export default {
  rules: {
    'max-function-lines': createRule('growth'),
    'max-function-lines-shrink': createRule('shrink')
  }
};
