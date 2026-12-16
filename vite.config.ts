import { defineConfig, Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'

/**
 * 资源版本号（发版时手动 +1，如 '212'）。
 * 关键：jsDelivr 对 gh 资源按【文件路径】缓存，且 purge API 对大 JS 常常无效、
 * ?v=查询戳也被忽略。唯一可靠破缓存的方法是【换文件名】。
 * 因此每次发版把 VERSION 改掉，构建产出 index-<VERSION>.js / index-<VERSION>.css，
 * 并让入口 go.html 指向这个全新 URL，必然触发 CDN 重新拉取。
 */
const VERSION = '220'
const CDN = 'https://cdn.jsdelivr.net/gh/ythg567/-@gh-pages'

/**
 * 把 index.html 里的 JS/CSS 引用改成 jsDelivr CDN 绝对地址（带版本号文件名）。
 * 入口 HTML 仍由 github.io 提供（返回正确 text/html、仅几百字节秒开）；
 * 大体积 JS/CSS 走 jsDelivr（快 5-10 倍，带正确 MIME 与 CORS）。
 */
function cdnAssets(): Plugin {
  return {
    name: 'cdn-assets',
    apply: 'build',
    transformIndexHtml(html) {
      return html
        .replace('src="./assets/index.js"', `src="${CDN}/assets/index-${VERSION}.js"`)
        .replace('href="./assets/index.css"', `href="${CDN}/assets/index-${VERSION}.css"`)
    }
  }
}

/**
 * 构建结束后：把 index.js/index.css 复制一份为带版本号的文件名，
 * 供 go.html 引用（真正的新 URL，绕过 jsDelivr 深缓存）。
 */
function versionedAssets(): Plugin {
  return {
    name: 'versioned-assets',
    apply: 'build',
    closeBundle() {
      const assetsDir = path.resolve(__dirname, 'dist/assets')
      const pairs = [
        ['index.js', `index-${VERSION}.js`],
        ['index.css', `index-${VERSION}.css`]
      ]
      for (const [src, dest] of pairs) {
        const from = path.join(assetsDir, src)
        const to = path.join(assetsDir, dest)
        if (fs.existsSync(from)) fs.copyFileSync(from, to)
      }
      // 同步更新 dist/go.html 的资源引用为带版本号 URL
      const goPath = path.resolve(__dirname, 'dist/go.html')
      if (fs.existsSync(goPath)) {
        let html = fs.readFileSync(goPath, 'utf-8')
        html = html.replace(/assets\/index[^"']*\.js/, `assets/index-${VERSION}.js`)
        html = html.replace(/assets\/index[^"']*\.css/, `assets/index-${VERSION}.css`)
        fs.writeFileSync(goPath, html, 'utf-8')
      }
    }
  }
}

export default defineConfig({
  plugins: [react(), cdnAssets(), versionedAssets()],
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: undefined,
        // 固定文件名（不带 hash）：避免飞书 CDN 缓存了旧的 index.html 后，
        // 引用已被删除的内容哈希 JS 导致「加载不出来」始终卡在加载占位。
        // 固定名后，任何版本的 index.html 都能解析到同一份 JS，彻底消除 404 卡死。
        entryFileNames: 'assets/index.js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name][extname]'
      }
    }
  },
  server: {
    port: 5173,
    host: true
  }
})
