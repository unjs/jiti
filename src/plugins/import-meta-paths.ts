import { dirname as nativeDirname } from "node:path";
import { fileURLToPath as nativeFileURLToPath } from "node:url";
import { expression, smart } from "@babel/template";
import type { NodePath, PluginObj } from "@babel/core";
import { cloneNode } from "@babel/types";
import type { Statement, MemberExpression, MetaProperty } from "@babel/types";
import { dirname } from "pathe";
import { fileURLToPath, pathToFileURL } from "mlly";

// Based on https://github.com/javiertury/babel-plugin-transform-import-meta/blob/master/src/index.ts v2.1.1 (MIT License)
// Modifications
// 1. Inlines resolved filename into the code when possible instead of injecting a require
// 2. Add support for import.meta.dirname and import.meta.filename

export default function importMetaPathsPlugin(
  _ctx: any,
  opts: { filename?: string },
) {
  return <PluginObj>{
    name: "import-meta-paths",
    visitor: {
      Program(path) {
        const metaObjects: Array<NodePath<MetaProperty>> = [];
        let needsMetaObject = false;
        const metaUrls: Array<NodePath<MemberExpression>> = [];
        const metaDirnames: Array<NodePath<MemberExpression>> = [];
        const metaFilenames: Array<NodePath<MemberExpression>> = [];

        path.traverse({
          MetaProperty(metaPath) {
            const { node, parentPath } = metaPath;
            if (node.meta.name !== "import" || node.property.name !== "meta") {
              return;
            }
            metaObjects.push(metaPath);
            if (
              !(
                (parentPath.isMemberExpression() ||
                  parentPath.isOptionalMemberExpression()) &&
                parentPath.node.object === node &&
                !parentPath.node.computed
              )
            ) {
              needsMetaObject = true;
            }
          },
          MemberExpression(memberExpPath) {
            const { node } = memberExpPath;

            if (
              node.object.type === "MetaProperty" &&
              node.object.meta.name === "import" &&
              node.object.property.name === "meta" &&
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

        if (needsMetaObject) {
          const identifier = path.scope.generateUidIdentifier("importMeta");
          const url = opts.filename && pathToFileURL(opts.filename);
          const filename = url && nativeFileURLToPath(url);
          path.scope.push({
            id: identifier,
            kind: "const",
            init: expression.ast`({
              __proto__: null,
              url: ${url ? JSON.stringify(url) : "require('url').pathToFileURL(__filename).toString()"},
              filename: ${filename ? JSON.stringify(filename) : "__filename"},
              dirname: ${filename ? JSON.stringify(nativeDirname(filename)) : "__dirname"},
              resolve: jitiESMResolve,
              env: process.env
            })`,
          });
          for (const meta of metaObjects) {
            meta.replaceWith(cloneNode(identifier));
          }
          return;
        }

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
    },
  };
}
