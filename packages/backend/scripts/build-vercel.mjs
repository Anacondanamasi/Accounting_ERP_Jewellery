import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, "..");

await build({
  entryPoints: [path.join(backendRoot, "src/server.ts")],
  outfile: path.join(backendRoot, "dist/vercel-app.cjs"),
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  sourcemap: false,
  alias: {
    "@jewelledger/shared": path.resolve(backendRoot, "../shared/src/index.ts"),
  },
  external: [
    "@prisma/client",
    ".prisma/client",
    "bcrypt",
    "pdfkit",
  ],
});

console.log("Built packages/backend/dist/vercel-app.cjs successfully.");
