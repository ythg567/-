import { defineConfig, Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * 把 index.html 里的 JS/CSS 引用改成 jsDelivr CDN 绝对地址。
 * 背景：github.io 在国内加载 1.1MB 的 index.js 极慢，飞书侧边栏卡在自带「加载中」骨架屏。
 * 入口 HTML 仍由 github.io 提供（返回正确 text/html、仅 592B 秒开）；
 * 大体积 JS/CSS 走 jsDelivr（快 5-10 倍，带正确 MIME 与 CORS）。
 * 用 ?v=构建时间戳 破 CDN 缓存，每次发版自动失效。
 */
function cdnAssets(): Plugin {
  const CDN = 'https://cdn.jsdelivr.net/gh/ythg567/-@gh-pages'
  const stamp = Date.now().toString(36)
  return {
    name: 'cdn-assets',
    apply: 'build',
    transformIndexHtml(html) {
      return html
        .replace('src="./assets/index.js"', `src="${CDN}/assets/index.js?v=${stamp}"`)
        .replace('href="./assets/index.css"', `href="${CDN}/assets/index.css?v=${stamp}"`)
    }
  }
}

export default defineConfig({
  plugins: [react(), cdnAssets()],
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
