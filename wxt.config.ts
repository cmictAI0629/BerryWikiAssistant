import { defineConfig } from 'wxt'

// BerryWiki 知识助手：OneBerryWiki 的浏览器扩展（问答、剪藏、速记）。
// 连接自己部署的 OneBerryWiki：服务器地址 + API Key，地址任意，所以要 <all_urls> 主机权限
// （扩展页发请求不受 CORS 限制、框选剪藏要截取当前页面、要往任意网页注入剪藏界面）。
// Public RSA-2048 SubjectPublicKeyInfo (DER base64); pins the Chrome extension ID to
// `kicfhlehfeojocgpneeceoejacbbafll` so dragging a new ZIP onto chrome://extensions
// updates the extension in place instead of installing duplicate copies.
const ASSISTANT_MANIFEST_PUBLIC_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAuJ0g3FeFojcEc80SqZpIkcmCWJhFTBQcE4JlNyK/by8GoqIL+jTwBobvJGg0HlDHW4YLiiKyS0IjBh8cx/ElAUbUzhrMBp37DGB2/7hLfE+YiZWNNz0SdH6uTsqqlRxj/A21wDJSHbVhX0jk0zwhod488Q3sQA61PDxfXbC+k7l6/k8iAJbnGMG8mdJd2zL4jvd95Zf9aaKjUjzK98sdspMW7psv6/+V1gRD6mfp0bSlYIAzkFbxtE+sDn/2fUE0T5z8OG5hv1eCYgvrQnljGvatFkQJA+E8ZfCaUbxK8kkwnlyX7XOmWa1t/NiPDTWoKxpQcugePOHVjg4ZGSvK+QIDAQAB'

export default defineConfig({
  modules: ['@wxt-dev/module-vue'],
  srcDir: 'src',
  manifest: {
    name: 'BerryWiki 知识助手',
    short_name: 'BerryWiki',
    key: ASSISTANT_MANIFEST_PUBLIC_KEY,
    description: '连接 OneBerryWiki：在浏览器里向知识库提问、一键剪藏网页、Markdown 速记。',
    permissions: ['storage', 'sidePanel', 'contextMenus', 'activeTab', 'scripting', 'tabs', 'notifications'],
    host_permissions: ['<all_urls>'],
    action: { default_title: 'BerryWiki 知识助手' },
    icons: { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 128: 'icon/128.png' },
    // 网页里的剪藏弹窗要显示扩展图标
    web_accessible_resources: [{ resources: ['icon/*.png'], matches: ['<all_urls>'] }],
    commands: {
      _execute_action: {
        suggested_key: { default: 'Alt+Shift+K' },
        description: '打开 BerryWiki 知识助手',
      },
      'open-side-panel': {
        suggested_key: { default: 'Alt+Shift+J' },
        description: '在侧边栏打开问答',
      },
      'smart-clip': {
        suggested_key: { default: 'Alt+Shift+S' },
        description: '智能剪藏当前网页',
      },
      'region-clip': {
        suggested_key: { default: 'Alt+Shift+A' },
        description: '框选剪藏',
      },
    },
  },
})
