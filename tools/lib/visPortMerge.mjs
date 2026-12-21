// Joins the ported modules of one kind into one body. A top-level name two modules both declare is emitted once
// when the declarations are the same text after transpile. When they differ, the later module's declaration and
// its references, and the imports of it from other modules, take a name like `clamp$paint`. A clash with a
// plistoVis binding fails.

import ts from "typescript";

// The top-level declarations of a transpiled body: their names and where they sit in it.
export function declarationsOf(body) {
  const sf = ts.createSourceFile("body.js", body, ts.ScriptTarget.ES2020, true);
  const out = [];
  for (const st of sf.statements) {
    const names = ts.isVariableStatement(st) ? st.declarationList.declarations.map((d) => d.name.getText()) : [];
    if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name) names.push(st.name.text);
    if (names.length === 0) continue;
    out.push({ names, text: st.getText().replace(/\s+/g, " "), start: st.getFullStart(), end: st.end });
  }
  return out;
}

const isKey = (node) => {
  const p = node.parent;
  if (ts.isPropertyAccessExpression(p) || ts.isQualifiedName(p)) return p.name === node || p.right === node;
  if (ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p) || ts.isMethodDeclaration(p)) return p.name === node;
  if (ts.isBindingElement(p)) return p.propertyName === node;
  return false;
};

// Renames by symbol, never by text. own: names declared at the top level; imported: free names bound elsewhere.
export function renameIn(body, own, imported) {
  const file = "body.js";
  const sf = ts.createSourceFile(file, body, ts.ScriptTarget.ES2020, true);
  const host = {
    ...ts.createCompilerHost({}),
    getSourceFile: (f) => (f === file ? sf : undefined),
    fileExists: (f) => f === file,
    readFile: (f) => (f === file ? body : undefined),
    getDefaultLibFileName: () => "lib.d.ts",
  };
  const options = { allowJs: true, noLib: true, noResolve: true, target: ts.ScriptTarget.ES2020 };
  const checker = ts.createProgram([file], options, host).getTypeChecker();
  const tops = new Map();
  for (const st of sf.statements) {
    const ids = [];
    if (ts.isVariableStatement(st)) ids.push(...st.declarationList.declarations.map((d) => d.name));
    if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name) ids.push(st.name);
    for (const id of ids) if (own.has(id.text)) tops.set(id.text, checker.getSymbolAtLocation(id));
  }
  const edits = [];
  const walk = (node) => {
    if (ts.isIdentifier(node)) {
      const to = own.get(node.text) ?? imported.get(node.text);
      const short = ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node;
      const sym = short ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
      const hit = own.has(node.text) ? sym && sym === tops.get(node.text) : to && !sym && !isKey(node);
      if (hit) edits.push({ start: node.getStart(), end: node.end, text: short ? `${node.text}: ${to}` : to });
    }
    ts.forEachChild(node, walk);
  };
  walk(sf);
  let out = body;
  for (const e of edits.sort((x, y) => y.start - x.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

const tagOf = (name) => name.replace(/^.*\//, "").replace(/\.[a-z]+$/, "");

// order: [{ name, file, body, bindings, deps, decls }]. Returns the joined body and the plistoVis bindings.
export function mergeModules(order, fail) {
  const owner = new Map();
  const renamed = new Map();
  const bindings = [];
  const bodies = [];
  for (const m of order) {
    const where = `gl/${m.name}`;
    const file = m.file ?? m.name;
    const imported = new Map();
    for (const dep of m.deps ?? []) {
      for (const n of dep.names) if (renamed.get(dep.file)?.has(n)) imported.set(n, renamed.get(dep.file).get(n));
    }
    let body = m.body;
    let decls = m.decls;
    const own = new Map();
    const names = decls.flatMap((d) => d.names.map((n) => [n, d]));
    for (const [n, d] of names) {
      const held = owner.get(n);
      if (held && !held.binding && held.where !== where && held.text !== d.text) own.set(n, `${n}$${tagOf(m.name)}`);
    }
    if (own.size > 0 || imported.size > 0) {
      body = renameIn(body, own, imported);
      decls = declarationsOf(body);
      renamed.set(file, own);
    }
    const cuts = [];
    for (const d of decls) {
      const seen = d.names.map((n) => {
        const held = owner.get(n);
        if (!held) {
          owner.set(n, { where, text: d.text });
          return false;
        }
        if (held.where === where) return false;
        if (held.text === d.text) return true;
        fail(`${n} is a top-level name in both ${held.where} and ${where}`);
        return false;
      });
      if (seen.every(Boolean)) cuts.push(d);
      else if (seen.some(Boolean)) fail(`${d.names.join(", ")} is only partly declared the same in ${where}`);
    }
    for (const d of cuts.reverse()) body = body.slice(0, d.start) + body.slice(d.end);
    bodies.push(body);
    for (const b of m.bindings) {
      const local = b.split(": ").pop();
      const held = owner.get(local);
      if (held && held.binding !== b) fail(`${local} is a top-level name in both ${held.where} and ${where}`);
      owner.set(local, { where, text: undefined, binding: b });
      if (!bindings.includes(b)) bindings.push(b);
    }
  }
  return { body: bodies.join("\n"), bindings };
}
