import { expression, smart, statement } from "@babel/template";
import type { NodePath, PluginObj } from "@babel/core";
import type { Statement, MemberExpression, MetaProperty } from "@babel/types";
import { dirname } from "pathe";
import { fileURLToPath, pathToFileURL } from "mlly";

// Based on https://github.com/javiertury/babel-plugin-transform-import-meta/blob/master/src/index.ts v2.1.1 (MIT License)
// Modifications
// 1. Inlines resolved filename into the code when possible instead of injecting a require
// 2. Add support for import.meta.dirname and import.meta.filename
// 3. Transform remaining non-static import.meta references (bare, destructuring, computed, optional)

const KNOWN_META_PROPERTIES = new Set([
  "url",
  "dirname",
  "filename",
  "resolve",
  "env",
]);

export default function importMetaPathsPlugin(
  ctx: { types: typeof import("@babel/types") },
  opts: { filename?: string },
) {
  const t = ctx.types;

  return <PluginObj>{
    name: "import-meta-paths",
    visitor: {
      Program: {
        enter(path) {
          const metaUrls: Array<NodePath<MemberExpression>> = [];
          const metaDirnames: Array<NodePath<MemberExpression>> = [];
          const metaFilenames: Array<NodePath<MemberExpression>> = [];

          path.traverse({
            MemberExpression(memberExpPath) {
              const { node } = memberExpPath;

              if (
                node.object.type === "MetaProperty" &&
                node.object.meta.name === "import" &&
                node.object.property.name === "meta" &&
                !node.computed &&
                node.property.type === "Identifier"
              ) {
                switch (node.property.name) {
                  case "url": {
                    metaUrls.push(memberExpPath);
                    break;
                  }
                  case "dirname": {
                    metaDirnames.push(memberExpPath);
                    break;
                  }
                  case "filename": {
                    metaFilenames.push(memberExpPath);
                    break;
                  }
                }
              }
            },
          });

          // Update import.meta.url
          for (const meta of metaUrls) {
            meta.replaceWith(
              smart.ast`${
                opts.filename
                  ? JSON.stringify(pathToFileURL(opts.filename))
                  : "require('url').pathToFileURL(__filename).toString()"
              }` as Statement,
            );
          }

          // Update import.meta.dirname
          for (const metaDirname of metaDirnames) {
            metaDirname.replaceWith(
              smart.ast`${
                opts.filename
                  ? JSON.stringify(
                      dirname(fileURLToPath(pathToFileURL(opts.filename))),
                    )
                  : "__dirname"
              }` as Statement,
            );
          }

          // Update import.meta.filename
          for (const metaFilename of metaFilenames) {
            metaFilename.replaceWith(
              smart.ast`${
                opts.filename
                  ? JSON.stringify(fileURLToPath(pathToFileURL(opts.filename)))
                  : "__filename"
              }` as Statement,
            );
          }
        },
        exit(path) {
          const bareMetas: Array<NodePath<MetaProperty>> = [];

          path.traverse({
            MetaProperty(metaPath) {
              const { node, parent } = metaPath;
              if (
                node.meta.name !== "import" ||
                node.property.name !== "meta"
              ) {
                return;
              }
              // Leave static access to unknown/custom properties (e.g. import.meta.custom)
              // untouched so async esmEval fallback continues to handle them.
              if (
                parent.type === "MemberExpression" &&
                parent.object === node &&
                !parent.computed &&
                parent.property.type === "Identifier" &&
                !KNOWN_META_PROPERTIES.has(parent.property.name)
              ) {
                return;
              }
              bareMetas.push(metaPath);
            },
          });

          if (bareMetas.length === 0) {
            return;
          }

          const metaId = path.scope.generateUidIdentifier("importMeta");
          const urlAst = opts.filename
            ? t.stringLiteral(pathToFileURL(opts.filename))
            : expression.ast(
                "require('url').pathToFileURL(__filename).toString()",
              );
          const dirnameAst = opts.filename
            ? t.stringLiteral(
                dirname(fileURLToPath(pathToFileURL(opts.filename))),
              )
            : t.identifier("__dirname");
          const filenameAst = opts.filename
            ? t.stringLiteral(fileURLToPath(pathToFileURL(opts.filename)))
            : t.identifier("__filename");

          const metaDecl = statement.ast`const ${metaId} = Object.assign(Object.create(null), { url: ${urlAst}, dirname: ${dirnameAst}, filename: ${filenameAst}, resolve: typeof jitiESMResolve === "function" ? jitiESMResolve : undefined, env: process.env });`;

          for (const metaPath of bareMetas) {
            metaPath.replaceWith(t.identifier(metaId.name));
          }

          path.unshiftContainer("body", metaDecl);
        },
      },
    },
  };
}
