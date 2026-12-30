export function functionSpacing(ts, typescript) {
  function hasFunctionInitializer({ initializer }) {
    return (
      Boolean(initializer) &&
      (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))
    );
  }

  function isFunction(node) {
    if (
      ts.isFunctionDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isConstructorDeclaration(node)
    ) {
      return true;
    }

    if (ts.isVariableStatement(node)) {
      return node.declarationList.declarations.some(hasFunctionInitializer);
    }

    return (
      (ts.isPropertyAssignment(node) || ts.isPropertyDeclaration(node)) &&
      hasFunctionInitializer(node)
    );
  }

  function preprocess(text, { filepath }) {
    const source = ts.createSourceFile(
      filepath ?? "input.ts",
      text,
      ts.ScriptTarget.Latest,
    );
    const positions = [];

    function visit(node) {
      ts.forEachChild(node, visit, (siblings) => {
        for (const [index, current] of siblings.entries()) {
          const previous = siblings[index - 1];
          if (previous && isFunction(previous) && isFunction(current)) {
            const boundary = current.getFullStart();
            const trailing = ts.getTrailingCommentRanges(text, boundary) ?? [];
            const start = trailing.at(-1)?.end ?? boundary;
            const whitespace = text.slice(start).match(/^\s*/)[0];
            if (!/\n[^\S\n]*\n/.test(whitespace)) positions.push(start);
          }
          visit(current);
        }
      });
    }

    visit(source);
    for (const position of positions.sort((a, b) => b - a)) {
      text = text.slice(0, position) + "\n\n" + text.slice(position);
    }
    return text;
  }

  return { parsers: { typescript: { ...typescript, preprocess } } };
}
