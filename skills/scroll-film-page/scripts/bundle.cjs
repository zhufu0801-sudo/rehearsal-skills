#!/usr/bin/env node
// 把能转的三维拆解打成一个 HTML：断网能开，双击能开，发给别人一个文件就行。
//
//   node bundle.cjs <网页文件夹> <输出.html>
//
// 模型、图片、样式、三维库都放进去，原来的文件不改。第一次要连网下载 three 和 esbuild（约 30 MB），
// 放在 ~/.cache/scroll-film-page，之后不用再下。用到的开源许可全文写在文件最后。
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const [folder, output] = process.argv.slice(2);
if (!folder || !output || !fs.existsSync(path.join(folder, 'page.js'))) {
  console.error('用法：node bundle.cjs <有 page.js 的文件夹> <输出.html>');
  process.exit(2);
}
const root = path.resolve(folder);
const cache = path.join(os.homedir(), '.cache', 'scroll-film-page');
const THREE = '0.169.0'; // 和 index.html 里写的同一版
const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', woff2: 'font/woff2' };

function tools() {
  const modules = path.join(cache, 'node_modules');
  const have = (name) => fs.existsSync(path.join(modules, name, 'package.json'));
  if (!have('three') || !have('esbuild') || require(path.join(modules, 'three', 'package.json')).version !== THREE) {
    console.log('下载 three 和 esbuild……');
    fs.mkdirSync(cache, { recursive: true });
    fs.writeFileSync(path.join(cache, 'package.json'), '{"private":true}');
    execFileSync('npm', ['i', '--no-audit', '--no-fund', '--silent', `three@${THREE}`, 'esbuild'], {
      cwd: cache,
      stdio: ['ignore', 'ignore', 'inherit'],
      shell: process.platform === 'win32',
    });
  }
  return { esbuild: require(path.join(modules, 'esbuild')), modules };
}

const dataUrl = (file) => {
  const type = TYPES[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream';
  return `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
};
const here = (name) => {
  const file = path.join(root, decodeURIComponent(name.split(/[?#]/)[0]));
  return !/^([a-z]+:|\/\/|#)/i.test(name) && fs.existsSync(file) && fs.statSync(file).isFile() ? file : '';
};

async function main() {
  const { esbuild, modules } = tools();
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-'));
  try {
    // 先问 config.js 用的是哪个模型
    const settings = path.join(work, 'config.cjs');
    await esbuild.build({ entryPoints: [path.join(root, 'config.js')], bundle: true, format: 'cjs', outfile: settings });
    const { model } = require(settings).PAGE;
    const file = model && here(model);
    if (model && !file) throw new Error(`config.js 写的模型找不到：${model}`);
    if (model && !/\.glb$/i.test(model)) throw new Error('只能放进 .glb。带着 .bin 和贴图的 .gltf，先在建模软件里另存成 .glb');

    fs.writeFileSync(
      path.join(work, 'model.js'),
      file ? `import model from ${JSON.stringify(file)};\nglobalThis.__embeddedModel = model;\n` : '',
    );
    fs.writeFileSync(path.join(work, 'start.js'), `import './model.js';\nimport ${JSON.stringify(path.join(root, 'page.js'))};\n`);
    const { outputFiles } = await esbuild.build({
      entryPoints: [path.join(work, 'start.js')],
      bundle: true,
      minify: true,
      write: false,
      format: 'iife',
      target: 'es2022',
      loader: { '.glb': 'binary' },
      nodePaths: [modules],
      alias: { 'three/addons': 'three/examples/jsm' },
    });

    let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const put = (pattern, change) => {
      if (!pattern.test(html)) throw new Error(`index.html 里没有找到 ${pattern}`);
      html = html.replace(pattern, change);
    };
    put(/\s*(<!--(?:(?!-->)[\s\S])*-->\s*)?<script type="importmap">[\s\S]*?<\/script>/, () => '');
    put(/<script type="module" src="(?:\.\/)?page\.js"><\/script>/, () => `<script>${outputFiles[0].text}</script>`);
    html = html.replace(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (all, name) =>
      here(name) ? `<style>${fs.readFileSync(here(name), 'utf8')}</style>` : all,
    );
    html = html.replace(/\b(src|href|poster)="([^"]+)"/g, (all, attribute, name) =>
      here(name) ? `${attribute}="${dataUrl(here(name))}"` : all,
    );
    const license = (text) => text.trim().replaceAll('--', '- -');
    const notices = [
      ['three.js', fs.readFileSync(path.join(modules, 'three', 'LICENSE'), 'utf8')],
      ['open-3d-skills（explode.js，改过）', fs.readFileSync(path.join(__dirname, '..', 'LICENSE-open-3d-skills.txt'), 'utf8')],
    ];
    html = `${html.trimEnd()}\n<!--\n${notices.map(([name, text]) => `${name}\n\n${license(text)}`).join('\n\n')}\n-->\n`;
    fs.writeFileSync(output, html);

    const left = [...html.matchAll(/\b(?:src|href)="(https?:\/\/[^"]+)"/g)].map((m) => m[1]);
    console.log(`写好 ${output}（${(fs.statSync(output).size / 1048576).toFixed(1)} MB${file ? '，模型在里面' : ''}）`);
    if (left.length) console.log(`· 还会连到外面，断网时会缺：${left.slice(0, 5).join('、')}`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(`✗ ${e.message}`);
  process.exit(1);
});
