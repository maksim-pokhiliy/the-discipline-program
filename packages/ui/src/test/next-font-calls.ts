import ts from "typescript";

export type LiteralValue = string | number | boolean | readonly LiteralValue[] | LiteralObject;
export type LiteralObject = { readonly [key: string]: LiteralValue };
export type NamedImport = { readonly imported: string; readonly local: string };
export type ModuleImport = {
  readonly module: string;
  readonly defaultBinding: string | undefined;
  readonly namespaceBinding: string | undefined;
  readonly namedImports: readonly NamedImport[];
};
export type NextFontCall = {
  readonly module: string;
  readonly imported: string;
  readonly binding: string | undefined;
  readonly isModuleConst: boolean;
  readonly optionKeys: readonly string[];
  readonly options: LiteralObject;
};
export type NextFontDeclaration = { readonly prop: string; readonly value: string };
export type MemberReference = { readonly object: string; readonly property: string };

const parseSource = (source: string): ts.SourceFile =>
  ts.createSourceFile("loader.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

const matchingNodes = <N extends ts.Node>(
  root: ts.Node,
  matches: (node: ts.Node) => node is N,
): N[] => {
  const nodes: N[] = [];
  const visit = (node: ts.Node): void => {
    if (matches(node)) {
      nodes.push(node);
    }

    ts.forEachChild(node, visit);
  };

  visit(root);

  return nodes;
};

export const moduleImports = (source: string): readonly ModuleImport[] =>
  matchingNodes(parseSource(source), ts.isImportDeclaration).flatMap((declaration) => {
    if (!ts.isStringLiteral(declaration.moduleSpecifier)) {
      return [];
    }

    const bindings = declaration.importClause?.namedBindings;

    return [
      {
        module: declaration.moduleSpecifier.text,
        defaultBinding: declaration.importClause?.name?.text,
        namespaceBinding:
          bindings && ts.isNamespaceImport(bindings) ? bindings.name.text : undefined,
        namedImports:
          bindings && ts.isNamedImports(bindings)
            ? bindings.elements.map(({ propertyName, name }) => ({
                imported: (propertyName ?? name).text,
                local: name.text,
              }))
            : [],
      },
    ];
  });

const sourceChecker = (file: ts.SourceFile): ts.TypeChecker => {
  const program = ts.createProgram(
    [file.fileName],
    { noLib: true, noResolve: true, types: [] },
    {
      getSourceFile: (name) => (name === file.fileName ? file : undefined),
      getDefaultLibFileName: () => "",
      writeFile: () => undefined,
      getCurrentDirectory: () => "",
      getDirectories: () => [],
      fileExists: (name) => name === file.fileName,
      readFile: (name) => (name === file.fileName ? file.text : undefined),
      getCanonicalFileName: (name) => name,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => "\n",
    },
  );

  return program.getTypeChecker();
};

const loaderImport = (
  callee: ts.Expression,
  checker: ts.TypeChecker,
): Pick<NextFontCall, "module" | "imported"> | undefined => {
  if (!ts.isIdentifier(callee)) {
    return undefined;
  }

  const binding = checker.getSymbolAtLocation(callee)?.declarations?.[0];

  if (!binding || !(ts.isImportClause(binding) || ts.isImportSpecifier(binding))) {
    return undefined;
  }

  const clause = ts.isImportClause(binding) ? binding : binding.parent.parent;
  const specifier = clause.parent.moduleSpecifier;

  if (
    clause.isTypeOnly ||
    (ts.isImportSpecifier(binding) && binding.isTypeOnly) ||
    !ts.isStringLiteral(specifier) ||
    !specifier.text.startsWith("next/font/")
  ) {
    return undefined;
  }

  return {
    module: specifier.text,
    imported: ts.isImportSpecifier(binding)
      ? (binding.propertyName ?? binding.name).text
      : "default",
  };
};

const optionKey = (property: ts.ObjectLiteralElementLike): string => {
  if (ts.isSpreadAssignment(property)) {
    return `...${property.expression.getText()}`;
  }

  const { name } = property;

  return ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)
    ? name.text
    : name.getText();
};

const literalEntry = (
  property: ts.ObjectLiteralElementLike,
): [string, LiteralValue] | undefined => {
  if (
    !ts.isPropertyAssignment(property) ||
    !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
  ) {
    return undefined;
  }

  const value = literalValue(property.initializer);

  return value === undefined ? undefined : [property.name.text, value];
};

const literalValue = (node: ts.Expression): LiteralValue | undefined => {
  if (ts.isStringLiteralLike(node)) {
    return node.text;
  }

  if (ts.isNumericLiteral(node)) {
    return Number(node.text);
  }

  if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) {
    return node.kind === ts.SyntaxKind.TrueKeyword;
  }

  if (ts.isArrayLiteralExpression(node)) {
    const values = node.elements.map(literalValue);

    return values.every((value) => value !== undefined) ? values : undefined;
  }

  if (ts.isObjectLiteralExpression(node)) {
    const entries = node.properties.map(literalEntry);

    return entries.every((entry) => entry !== undefined) ? Object.fromEntries(entries) : undefined;
  }

  return undefined;
};

const isModuleVariableList = (list: ts.Node): list is ts.VariableDeclarationList =>
  ts.isVariableDeclarationList(list) &&
  ts.isVariableStatement(list.parent) &&
  ts.isSourceFile(list.parent.parent);

export const nextFontCalls = (source: string): readonly NextFontCall[] => {
  const file = parseSource(source);
  const checker = sourceChecker(file);

  return matchingNodes(file, ts.isCallExpression).flatMap((call) => {
    const loader = loaderImport(call.expression, checker);

    if (!loader) {
      return [];
    }

    const parent = call.parent;
    const binding =
      ts.isVariableDeclaration(parent) &&
      parent.initializer === call &&
      ts.isIdentifier(parent.name)
        ? parent.name.text
        : undefined;
    const list = parent.parent;
    const argument = call.arguments[0];
    const properties =
      argument && ts.isObjectLiteralExpression(argument) ? argument.properties : [];

    return [
      {
        ...loader,
        binding,
        isModuleConst:
          binding !== undefined &&
          isModuleVariableList(list) &&
          (list.flags & ts.NodeFlags.BlockScoped) === ts.NodeFlags.Const,
        optionKeys: properties.map(optionKey),
        options: Object.fromEntries(
          properties.map(literalEntry).filter((entry) => entry !== undefined),
        ),
      },
    ];
  });
};

const isLiteralArray = (value: LiteralValue | undefined): value is readonly LiteralValue[] =>
  Array.isArray(value);

export const nextFontDeclarations = (
  call: NextFontCall,
): readonly NextFontDeclaration[] | undefined => {
  if (!call.optionKeys.includes("declarations")) {
    return [];
  }

  const value = call.options.declarations;

  if (!isLiteralArray(value)) {
    return undefined;
  }

  const declarations: NextFontDeclaration[] = [];

  for (const item of value) {
    if (
      typeof item !== "object" ||
      isLiteralArray(item) ||
      Object.keys(item).length !== 2 ||
      typeof item.prop !== "string" ||
      typeof item.value !== "string"
    ) {
      return undefined;
    }

    declarations.push({ prop: item.prop, value: item.value });
  }

  return declarations;
};

export const joinedClassNames = (
  source: string,
  binding: string,
): readonly MemberReference[] | undefined => {
  const file = parseSource(source);
  const checker = sourceChecker(file);
  const module = checker.getSymbolAtLocation(file);
  const exported =
    module && checker.getExportsOfModule(module).find((entry) => entry.name === binding);
  const specifier = exported?.declarations?.find(ts.isExportSpecifier);
  const declaration =
    specifier && !ts.isTypeOnlyExportDeclaration(specifier)
      ? checker.getExportSpecifierLocalTargetSymbol(specifier)?.valueDeclaration
      : exported?.valueDeclaration;
  const template =
    declaration &&
    ts.isVariableDeclaration(declaration) &&
    isModuleVariableList(declaration.parent) &&
    declaration.initializer;

  if (!template || !ts.isTemplateExpression(template) || template.head.text !== "") {
    return undefined;
  }

  const members: MemberReference[] = [];

  for (const { expression, literal } of template.templateSpans) {
    if (
      literal.text !== (ts.isTemplateTail(literal) ? "" : " ") ||
      !ts.isPropertyAccessExpression(expression) ||
      expression.questionDotToken ||
      !ts.isIdentifier(expression.expression) ||
      !ts.isIdentifier(expression.name)
    ) {
      return undefined;
    }

    members.push({ object: expression.expression.text, property: expression.name.text });
  }

  return members;
};
