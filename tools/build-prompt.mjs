// prompts/part-designer.md（AIへの指示の元データ）から、各環境用のファイルを作る
//   docs/ai-prompt.js                              … Webアプリの「AIへの依頼文をコピー」
//   skills/photo-to-stl/references/part-designer.md … Claudeスキル
//   skills/photo-to-stl/scripts/spec-to-stl.mjs     … Claudeスキル用のSTL出力コマンド
//   gemini/gem-instructions.md                      … Gemini のスキル／Gem の指示文
// 実行: npm run build:prompt
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';

const url = (p) => new URL('../' + p, import.meta.url);
const md = readFileSync(url('prompts/part-designer.md'), 'utf8').trim();
const AUTO = '自動生成ファイル（元: prompts/part-designer.md）。直接編集せず、元ファイルを直して npm run build:prompt を実行してください。';

// 1. Webアプリ
const oneShot = md + '\n\n---\nこれから部品の写真を送ります。上の手順で部品データJSONを作ってください。\n';
writeFileSync(url('docs/ai-prompt.js'), `// ${AUTO}\nwindow.TOOLS3D_AI_PROMPT = ${JSON.stringify(oneShot)};\n`);

// 2. Claudeスキル
mkdirSync(url('skills/photo-to-stl/references'), { recursive: true });
mkdirSync(url('skills/photo-to-stl/scripts'), { recursive: true });
writeFileSync(url('skills/photo-to-stl/references/part-designer.md'), `<!-- ${AUTO} -->\n\n${md}\n`);
copyFileSync(url('tools/spec-to-stl.mjs'), url('skills/photo-to-stl/scripts/spec-to-stl.mjs'));
copyFileSync(url('docs/mesh.js'), url('skills/photo-to-stl/scripts/mesh.js'));
copyFileSync(url('docs/print-advice.js'), url('skills/photo-to-stl/scripts/print-advice.js'));
copyFileSync(url('docs/stl-data.js'), url('skills/photo-to-stl/scripts/stl-data.js'));

// 3. Gemini Gem
const gem = md + `

## Gemini（スキル／Gem）での補足
- ここではSTLファイルを直接作らない。部品データJSONを出し、3D Tools のWebアプリで大事な寸法の実測とSTL書き出しをしてもらう
- WebアプリのURL: https://s-suzuki-gakuen.github.io/3d-tools/
- JSONは必ず1つの \`\`\`json コードブロックにまとめ、途中で省略しない（「...」で略さない）。長くなっても全部出す
- ユーザーがWebアプリの「エラーをAIに伝える文」を送ってきたら、エラーの原因を直したJSONを全部出し直す
`;
mkdirSync(url('gemini'), { recursive: true });
writeFileSync(url('gemini/gem-instructions.md'), `<!-- ${AUTO} -->\n\n${gem}`);

console.log('更新: docs/ai-prompt.js, skills/photo-to-stl/references/part-designer.md, skills/photo-to-stl/scripts/{spec-to-stl.mjs,mesh.js,print-advice.js,stl-data.js}, gemini/gem-instructions.md');
