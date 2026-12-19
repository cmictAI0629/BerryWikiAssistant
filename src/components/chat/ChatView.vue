<template>
  <div class="chat">
    <div ref="scroller" class="chat__list">
      <div v-if="!messages.length" class="chat__empty">
        <AgentAvatar :agent="currentAgent" :size="48" />
        <h2>{{ currentAgent?.name || 'BerryWiki' }}</h2>
        <p>{{ currentAgent?.description || '向你的知识库提问，边浏览边问，不打断当前工作。' }}</p>
        <div class="chat__tips">
          <button type="button" @click="askAboutPage('总结一下这个网页的要点')">总结当前网页</button>
          <button type="button" @click="askAboutPage('这个网页的内容和知识库里哪些资料相关？')">找知识库里的相关资料</button>
        </div>
      </div>

      <div v-for="(m, i) in messages" :key="i" class="msg" :class="`msg--${m.role}`">
        <template v-if="m.role === 'user'">
          <div class="msg__bubble">
            <div v-if="m.pageTitle" class="msg__page">📄 附带网页：{{ m.pageTitle }}</div>
            <img v-for="(img, k) in m.images || []" :key="k" :src="img" class="msg__img" alt="" />
            <div class="msg__text">{{ m.content }}</div>
          </div>
        </template>
        <template v-else>
          <details v-if="m.thinking" class="msg__thinking">
            <summary>{{ m.streaming && !m.content ? '思考中…' : '思考过程' }}</summary>
            <div class="bw-md" v-html="renderMarkdown(m.thinking)" />
          </details>
          <ul v-if="m.steps?.length" class="msg__steps">
            <li v-for="s in m.steps" :key="s.id" :class="`is-${s.status}`">
              <div class="msg__step-head">
                <span class="msg__step-dot" />
                <span class="msg__step-name">{{ toolLabel(s.name) }}<template v-if="s.detail">：「{{ s.detail }}」</template></span>
                <small v-if="s.status === 'failed'">失败</small>
              </div>
              <div v-if="s.result" class="msg__step-result">{{ s.result }}</div>
            </li>
          </ul>
          <div v-if="m.content" class="msg__answer bw-md" v-html="renderMarkdown(m.content)" />
          <div v-else-if="m.streaming && !m.thinking" class="msg__typing">
            <i /><i /><i />
            <span v-if="waited >= 5">{{ m.steps?.length ? '正在生成回答' : '正在思考' }}… {{ waited }} 秒</span>
          </div>
          <p v-if="m.error" class="msg__error">{{ m.error }}</p>
          <details v-if="m.references?.length" class="msg__refs">
            <summary>引用了 {{ m.references.length }} 条资料</summary>
            <a v-for="(r, k) in m.references" :key="r.id || k" class="msg__ref" href="#" @click.prevent="openReference(r)">
              <b>{{ k + 1 }}. {{ r.knowledge_title || r.knowledge_filename || '未命名文档' }}</b>
              <span>{{ snippet(r.content) }}</span>
            </a>
          </details>
          <div v-if="!m.streaming && m.content" class="msg__tools">
            <button type="button" title="复制回答" @click="copy(m.content)">{{ copied === i ? '已复制' : '复制' }}</button>
          </div>
        </template>
      </div>
    </div>

    <div v-if="queue.length || serverBusySince || waitNotice" class="queue bw-card">
      <template v-if="serverBusySince">
        <p class="queue__title">上一条回答还在服务器上生成，答完后自动发送下面的问题（已等 {{ serverWaited }} 秒）</p>
      </template>
      <p v-else-if="queue.length" class="queue__title">正在回答，下面的问题答完后依次发送</p>
      <p v-if="waitNotice" class="queue__notice">{{ waitNotice }}</p>
      <ol v-if="queue.length" class="queue__list">
        <li v-for="(q, k) in queue" :key="k">
          <span>{{ q }}</span>
          <button type="button" title="不发这条了" @click="queue.splice(k, 1)">✕</button>
        </li>
      </ol>
      <div v-if="queue.length || serverBusySince" class="queue__actions">
        <button v-if="serverBusySince" type="button" class="queue__primary" @click="stopServerRun">停止上一条，马上发</button>
        <button type="button" @click="cancelQueue">全部取消</button>
      </div>
    </div>

    <div class="composer bw-card" :class="{ 'is-busy': busy }">
      <div v-if="images.length || withPage" class="composer__chips">
        <span v-if="withPage" class="composer__chip">📄 附带当前网页 <button type="button" @click="withPage = false">✕</button></span>
        <span v-for="(img, k) in images" :key="k" class="composer__thumb">
          <img :src="img" alt="" /><button type="button" @click="images.splice(k, 1)">✕</button>
        </span>
      </div>
      <textarea ref="input" v-model="query" class="composer__input" rows="2"
        :placeholder="`向${currentAgent?.name || '知识库'}提问…（Enter 发送，Shift+Enter 换行）`"
        @keydown.enter.exact.prevent="send()" @paste="onPaste" />
      <div class="composer__bar">
        <select v-model="kbScope" class="bw-select composer__scope" aria-label="提问范围">
          <option value="">全部知识库</option>
          <option v-for="kb in knowledgeBases" :key="kb.id" :value="kb.id">{{ kb.name }}</option>
        </select>
        <label class="composer__agent">
          <AgentAvatar :agent="currentAgent" :size="18" />
          <select v-model="agentId" class="bw-select" aria-label="智能体">
            <option v-for="a in agents" :key="a.id" :value="a.id">{{ a.name }}</option>
          </select>
        </label>
        <button type="button" class="composer__icon" :class="{ 'is-on': withPage }" title="附带当前网页内容一起提问"
          @click="withPage = !withPage">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/></svg>
        </button>
        <button v-if="busy" type="button" class="composer__send is-stop" title="停止生成" @click="stop">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>
        </button>
        <button v-else type="button" class="composer__send" :disabled="!query.trim()" title="发送" @click="send()">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { browser } from 'wxt/browser'
import { storage } from 'wxt/utils/storage'
import AgentAvatar from '@/components/AgentAvatar.vue'
import {
  ApiError, askStream, createSession, findRunningAnswer, stopGeneration, TURN_RUNNING,
  type Agent, type KnowledgeBase, type Reference, type StreamEvent,
} from '@/lib/api'
import { renderMarkdown } from '@/lib/markdown'
import { saveSettings, webBaseUrl, getSettings } from '@/lib/settings'

interface Step {
  id: string
  name: string
  status: 'running' | 'done' | 'failed'
  /** 工具参数里的检索问句 / 网址等，显示在步骤名后面 */
  detail?: string
  /** 工具结果的一句话（如「检索到 5 条相关内容」） */
  result?: string
}
interface Message {
  role: 'user' | 'assistant'
  content: string
  thinking?: string
  steps?: Step[]
  references?: Reference[]
  error?: string
  streaming?: boolean
  images?: string[]
  pageTitle?: string
}

const props = defineProps<{ agents: Agent[]; knowledgeBases: KnowledgeBase[]; defaultAgentId: string }>()

// 对话存在 session 区：关掉侧边栏再打开还在，关浏览器就清掉
const conversationItem = storage.defineItem<{ sessionId: string; messages: Message[] } | null>('session:conversation', { fallback: null })

const messages = ref<Message[]>([])
const sessionId = ref('')
const query = ref('')
const images = ref<string[]>([])
const withPage = ref(false)
const kbScope = ref('')
const agentId = ref('')
const busy = ref(false)
const copied = ref(-1)
const scroller = ref<HTMLElement>()
const input = ref<HTMLTextAreaElement>()
let controller: AbortController | null = null
const waited = ref(0)
let waitTimer: ReturnType<typeof setInterval> | undefined
let assistantMessageId = ''

// ---- 排队 ----
// 同一个会话同时只能答一条。正在回答时再提问（连着划词「问知识助手」最常见）先排队，答完自动发；
// 服务器上还有一条在生成（侧边栏关掉再打开、网络断过，扩展自己不知道）时，问题也放进队列，
// 每隔几秒看一次那条答完没有，答完再发；也可以直接停掉那条马上发。
const queue = ref<string[]>([])
/** >0：服务器上还有回答在生成，从这个时间开始等 */
const serverBusySince = ref(0)
const serverWaited = ref(0)
const SERVER_POLL_MS = 4000
// 后端超过 30 分钟没进展的回答会被当作中断自动放行，等到这里也就够了
const SERVER_WAIT_LIMIT_MS = 35 * 60 * 1000
let serverPoll: ReturnType<typeof setInterval> | undefined
let serverTick: ReturnType<typeof setInterval> | undefined
const waitNotice = ref('')

const currentAgent = computed(() => props.agents.find((a) => a.id === agentId.value) || null)

watch(() => [props.agents, props.defaultAgentId] as const, ([agents, def]) => {
  if (agents.some((a) => a.id === agentId.value)) return
  agentId.value = agents.some((a) => a.id === def) ? def
    : agents.find((a) => a.id === 'builtin-smart-reasoning')?.id || agents[0]?.id || ''
}, { immediate: true })
watch(agentId, (id, old) => { if (id && old) void saveSettings({ defaultAgentId: id }) })

void conversationItem.getValue().then((c) => {
  if (c && !messages.value.length) {
    sessionId.value = c.sessionId
    messages.value = c.messages.map((m) => ({ ...m, streaming: false }))
    scrollToEnd()
  }
})

function persist() {
  void conversationItem.setValue({ sessionId: sessionId.value, messages: messages.value.slice(-40) })
}

function scrollToEnd() {
  void nextTick(() => scroller.value?.scrollTo({ top: scroller.value.scrollHeight }))
}

const TOOL_LABELS: Record<string, string> = {
  query_understand: '理解问题',
  knowledge_search: '检索知识库',
  search_knowledge: '检索知识库',
  search_memory: '回忆历史对话',
  query_knowledge_graph: '查询知识图谱',
  list_documents: '浏览文档列表',
  grep_chunks: '全文检索',
  list_knowledge_chunks: '读取文档片段',
  get_document_info: '查看文档信息',
  read_document: '阅读文档',
  web_search: '联网搜索',
  web_fetch: '读取网页',
  database_query: '查询数据库',
  data_analysis: '数据分析',
  sequentialthinking: '分步思考',
  todo_write: '整理任务',
  shell_exec: '在沙箱中执行',
  read_file: '读取文件',
}
/** 工具参数里最能说明「在做什么」的一项 */
function stepDetail(args: unknown): string {
  if (!args || typeof args !== 'object') return ''
  const a = args as Record<string, unknown>
  const pick = [a.query, a.queries, a.keyword, a.keywords, a.pattern, a.url, a.question, a.title]
    .map((v) => (Array.isArray(v) ? v.join('、') : v))
    .find((v) => typeof v === 'string' && v.trim()) as string | undefined
  if (!pick) return ''
  const t = pick.replace(/\s+/g, ' ').trim()
  return t.length > 40 ? `${t.slice(0, 40)}…` : t
}

function stepResult(e: StreamEvent): string {
  const text = (typeof e.content === 'string' && e.content) || (typeof e.data?.output === 'string' && e.data.output) || ''
  const t = text.replace(/\s+/g, ' ').trim()
  if (!t || t.startsWith('Calling tool')) return ''
  return t.length > 60 ? `${t.slice(0, 60)}…` : t
}

function toolLabel(name: string) {
  return TOOL_LABELS[name] || (name.startsWith('wiki_') ? '查阅 Wiki' : `调用 ${name}`)
}

function snippet(text?: string) {
  // 片段是 Markdown 原文，去掉标题、加粗、表格等符号再截断
  const t = (text || '').replace(/[#*`>|_]+|-{3,}|\.{3}/g, ' ').replace(/\s+/g, ' ').trim()
  return t.length > 90 ? `${t.slice(0, 90)}…` : t
}

async function openReference(r: Reference) {
  if (r.knowledge_source && /^https?:\/\//.test(r.knowledge_source)) {
    void browser.tabs.create({ url: r.knowledge_source })
    return
  }
  const web = webBaseUrl((await getSettings()).baseUrl)
  if (web && r.knowledge_base_id) void browser.tabs.create({ url: `${web}/platform/knowledge-bases/${encodeURIComponent(r.knowledge_base_id)}` })
}

async function copy(text: string) {
  await navigator.clipboard.writeText(text)
  copied.value = messages.value.findIndex((m) => m.content === text)
  setTimeout(() => { copied.value = -1 }, 1500)
}

/** 读当前标签页的标题、地址和正文（最多 12000 字） */
async function readActivePage(): Promise<{ title: string; url: string; text: string } | null> {
  const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true })
  if (!tab?.id) return null
  try {
    const [res] = await browser.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => ({ title: document.title, url: location.href, text: (document.body?.innerText || '').slice(0, 12000) }),
    })
    return (res?.result as { title: string; url: string; text: string }) || null
  } catch {
    return null // 浏览器内置页面等读不了
  }
}

function askAboutPage(q: string) {
  withPage.value = true
  void send(q)
}

function onPaste(e: ClipboardEvent) {
  const file = Array.from(e.clipboardData?.items || []).find((it) => it.type.startsWith('image/'))?.getAsFile()
  if (!file) return
  if (!currentAgent.value?.config?.image_upload_enabled) return // 这个智能体不支持图片，当普通粘贴
  e.preventDefault()
  const reader = new FileReader()
  reader.onload = () => images.value.push(String(reader.result))
  reader.readAsDataURL(file)
}

/** 外部（弹出面板、右键菜单）转交过来的问题 */
async function ask(q: string, opts: { agentId?: string; knowledgeBaseIds?: string[] } = {}) {
  if (opts.agentId && props.agents.some((a) => a.id === opts.agentId)) agentId.value = opts.agentId
  if (opts.knowledgeBaseIds) kbScope.value = opts.knowledgeBaseIds[0] || ''
  await send(q)
}

async function send(text?: string) {
  const q = (text ?? query.value).trim()
  if (!q || !agentId.value) return
  if (busy.value || serverBusySince.value) {
    queue.value.push(q)
    query.value = ''
    return
  }
  busy.value = true
  query.value = ''
  const imgs = images.value.splice(0)

  let page: Awaited<ReturnType<typeof readActivePage>> = null
  if (withPage.value) page = await readActivePage()
  const fullQuery = page
    ? `以下是我正在浏览的网页，请结合它回答。\n【网页标题】${page.title}\n【网页地址】${page.url}\n【网页内容】\n${page.text}\n\n【我的问题】${q}`
    : q

  messages.value.push({ role: 'user', content: q, images: imgs, pageTitle: page?.title })
  const reply: Message = { role: 'assistant', content: '', streaming: true, steps: [] }
  messages.value.push(reply)
  const msg = messages.value[messages.value.length - 1]! // 取响应式代理，后面的修改才会刷新界面
  scrollToEnd()

  controller = new AbortController()
  assistantMessageId = ''
  waited.value = 0
  clearInterval(waitTimer)
  waitTimer = setInterval(() => { waited.value += 1 }, 1000)
  try {
    if (!sessionId.value) sessionId.value = await createSession(q.slice(0, 40))
    await askStream(sessionId.value, {
      query: fullQuery,
      agentId: agentId.value,
      knowledgeBaseIds: kbScope.value ? [kbScope.value] : undefined,
      images: imgs,
      signal: controller.signal,
      onEvent: (e) => onEvent(msg, e),
    })
  } catch (e) {
    if (e instanceof ApiError && e.code === TURN_RUNNING) {
      // 服务器还没答完上一条：撤回刚放上去的这一问一答，问题回到队首，等那条答完再发
      const at = messages.value.indexOf(msg)
      if (at > 0) messages.value.splice(at - 1, 2)
      queue.value.unshift(q)
      startServerWait()
    } else {
      msg.error = (e as Error).message
    }
  } finally {
    clearInterval(waitTimer)
    msg.streaming = false
    busy.value = false
    controller = null
    persist()
    scrollToEnd()
    drainQueue()
  }
}

function drainQueue() {
  if (busy.value || serverBusySince.value || !queue.value.length) return
  const next = queue.value.shift()!
  void nextTick(() => send(next))
}

function startServerWait() {
  if (serverBusySince.value) return
  serverBusySince.value = Date.now()
  serverWaited.value = 0
  waitNotice.value = ''
  serverTick = setInterval(() => { serverWaited.value = Math.round((Date.now() - serverBusySince.value) / 1000) }, 1000)
  serverPoll = setInterval(() => void checkServerFree(), SERVER_POLL_MS)
}

function endServerWait() {
  clearInterval(serverPoll)
  clearInterval(serverTick)
  serverBusySince.value = 0
}

async function checkServerFree() {
  if (!serverBusySince.value || !sessionId.value) return
  if (Date.now() - serverBusySince.value > SERVER_WAIT_LIMIT_MS) {
    endServerWait()
    waitNotice.value = '等了很久上一条还没答完，排队的问题已经清空。可以点「新对话」换个会话再问。'
    queue.value = []
    return
  }
  try {
    if (await findRunningAnswer(sessionId.value)) return
  } catch {
    return // 查不到就下一轮再看
  }
  endServerWait()
  drainQueue()
}

/** 停掉服务器上那条，马上发排队的问题 */
async function stopServerRun() {
  if (!sessionId.value) return
  try {
    const id = await findRunningAnswer(sessionId.value)
    if (id) await stopGeneration(sessionId.value, id)
  } catch { /* 停不掉也没关系，发的时候服务器会再说一次 */ }
  endServerWait()
  // 给服务器一点时间收尾，再发
  setTimeout(drainQueue, 800)
}

function cancelQueue() {
  endServerWait()
  queue.value = []
  waitNotice.value = ''
}

function onEvent(msg: Message, e: StreamEvent) {
  switch (e.response_type) {
    case 'agent_query':
      assistantMessageId = e.assistant_message_id || e.data?.assistant_message_id || ''
      break
    case 'thinking':
      if (e.content) msg.thinking = (msg.thinking || '') + e.content
      break
    case 'answer':
      if (e.content) msg.content += e.content
      break
    case 'tool_call': {
      const id = e.data?.tool_call_id || String(msg.steps!.length)
      // 同一个调用可能先后推两次（参数补全），只保留一条
      const existing = msg.steps!.find((s) => s.id === id)
      const detail = stepDetail(e.data?.arguments)
      if (existing) { if (detail) existing.detail = detail }
      else msg.steps!.push({ id, name: e.data?.tool_name || '工具', status: 'running', detail })
      break
    }
    case 'tool_result': {
      const step = msg.steps!.find((s) => s.id === e.data?.tool_call_id)
      if (step) {
        step.status = e.data?.success === false ? 'failed' : 'done'
        step.result = e.data?.success === false ? (e.data?.error || stepResult(e)) : stepResult(e)
      }
      collectReferences(msg, e.data)
      break
    }
    case 'references':
      if (e.knowledge_references?.length) msg.references = e.knowledge_references
      break
    case 'error':
      msg.error = e.content || e.data?.error || '回答出错了'
      break
    case 'tool_approval_required':
    case 'mcp_oauth_required':
    case 'install_prompt':
      msg.error = e.response_type === 'mcp_oauth_required'
        ? '这个智能体用到的 MCP 服务需要授权，请到 OneBerryWiki 网页端完成授权后再提问。'
        : '这个智能体要调用的工具需要人工确认，扩展里没法批准。请换一个智能体，或到 OneBerryWiki 网页端使用。'
      void stop()
      break
    case 'complete':
      if (typeof e.data?.final_content === 'string' && e.data.final_content) msg.content = e.data.final_content
      msg.steps!.forEach((s) => { if (s.status === 'running') s.status = 'done' })
      break
  }
  scrollToEnd()
}

/**
 * 智能推理模式不单独推送引用（只有快速问答会发 references 事件），引用藏在工具结果里：
 * 检索类工具的 data.results（片段），读文档类工具的 knowledge_id / knowledge_title（整篇）。
 * 按文档去重；读过全文的排在前面，最多 8 条。
 */
function collectReferences(msg: Message, data?: Record<string, any>) {
  if (!data || data.success === false) return
  const refs = msg.references ? [...msg.references] : []
  const add = (r: Reference, front = false) => {
    if (!r.knowledge_id) return
    const i = refs.findIndex((x) => x.knowledge_id === r.knowledge_id)
    if (i >= 0) {
      const existing = refs[i]!
      refs[i] = { ...r, ...existing, knowledge_base_id: existing.knowledge_base_id || r.knowledge_base_id }
      if (front) refs.unshift(...refs.splice(i, 1))
    } else if (front) refs.unshift(r)
    else refs.push(r)
  }
  if (Array.isArray(data.results)) {
    for (const r of data.results) {
      add({
        id: r.chunk_id || r.id || r.knowledge_id,
        knowledge_id: r.knowledge_id,
        knowledge_title: r.knowledge_title,
        knowledge_base_id: r.knowledge_base_id,
        knowledge_source: r.knowledge_source,
        content: r.match_snippet || r.content,
      })
    }
  } else if (data.knowledge_id) {
    add({
      id: data.knowledge_id,
      knowledge_id: data.knowledge_id,
      knowledge_title: data.knowledge_title || data.document?.file_name || data.document?.title,
      knowledge_base_id: data.knowledge_base_id || data.document?.knowledge_base_id,
      knowledge_source: data.document?.source,
      content: data.document?.description,
    }, true)
  }
  msg.references = refs.slice(0, 8)
}

async function stop() {
  controller?.abort()
  if (sessionId.value && assistantMessageId) await stopGeneration(sessionId.value, assistantMessageId).catch(() => {})
}

function reset() {
  if (busy.value) void stop()
  cancelQueue()
  messages.value = []
  sessionId.value = ''
  withPage.value = false
  images.value = []
  void conversationItem.setValue(null)
  void nextTick(() => input.value?.focus())
}

defineExpose({ ask, reset })
</script>

<style scoped>
.chat { display: flex; flex-direction: column; height: 100%; min-height: 0; }

.chat__list {
  flex: 1;
  min-height: 0;
  padding: 12px 14px 8px;
  overflow-y: auto;
}

.chat__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 48px 12px 24px;
  text-align: center;
}

.chat__empty h2 { margin: 6px 0 0; font-size: 16px; }
.chat__empty p { margin: 0; color: var(--bw-text-2); font-size: 13px; }
.chat__tips { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 14px; }

.chat__tips button {
  padding: 7px 14px;
  border: 1px solid var(--bw-line);
  border-radius: 999px;
  background: var(--bw-card);
  font-size: 12px;
  cursor: pointer;
}

.chat__tips button:hover { border-color: var(--bw-brand); color: var(--bw-brand); }

.msg { margin-bottom: 14px; }
.msg--user { display: flex; justify-content: flex-end; }

.msg__bubble {
  max-width: 88%;
  padding: 9px 13px;
  border-radius: 15px 15px 4px 15px;
  background: var(--bw-brand-grad);
  color: #fff;
  box-shadow: 0 6px 14px -8px rgba(8, 145, 178, 0.65);
}

.msg__text { white-space: pre-wrap; word-break: break-word; }
.msg__page { margin-bottom: 4px; font-size: 12px; opacity: 0.9; }
.msg__img { display: block; max-width: 100%; max-height: 160px; margin-bottom: 6px; border-radius: 8px; }

.msg__thinking, .msg__refs {
  margin-bottom: 8px;
  padding: 6px 10px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--bw-text) 4%, transparent);
  font-size: 12px;
  color: var(--bw-text-2);
}

.msg__thinking summary, .msg__refs summary { cursor: pointer; }
.msg__thinking .bw-md { margin-top: 6px; font-size: 12px; }

.msg__steps { margin: 0 0 8px; padding: 0; list-style: none; font-size: 12px; color: var(--bw-text-2); }
.msg__steps li {
  margin-bottom: 6px;
  padding: 7px 10px;
  border: 1px solid var(--bw-line-strong);
  border-radius: 11px;
  background: var(--bw-brand-soft);
}
.msg__step-head { display: flex; align-items: center; gap: 6px; min-width: 0; font-weight: 600; color: var(--bw-brand); }
.msg__step-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msg__step-result { margin: 4px 0 0 13px; color: var(--bw-text-2); font-size: 11.5px; }
.msg__steps small { color: var(--bw-danger); }

.msg__step-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--bw-success);
}

.is-running .msg__step-dot { background: var(--bw-brand); animation: pulse 1s ease-in-out infinite; }
.is-failed .msg__step-dot { background: var(--bw-danger); }

@keyframes pulse { 50% { opacity: 0.3; } }

.msg__answer {
  padding: 11px 13px;
  border-radius: 15px 15px 15px 4px;
  background: var(--bw-card);
  border: 1px solid var(--bw-line);
  box-shadow: var(--bw-shadow);
  font-size: 13.5px;
}
.msg__error { margin: 6px 0 0; color: var(--bw-danger); font-size: 13px; }

.msg__typing { display: inline-flex; align-items: center; gap: 4px; padding: 6px 0; }
.msg__typing span { margin-left: 6px; color: var(--bw-text-3); font-size: 12px; }
.msg__typing i { width: 6px; height: 6px; border-radius: 50%; background: var(--bw-text-3); animation: pulse 1s ease-in-out infinite; }
.msg__typing i:nth-child(2) { animation-delay: 0.15s; }
.msg__typing i:nth-child(3) { animation-delay: 0.3s; }

.msg__ref {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 6px;
  padding: 6px 8px;
  border-radius: 8px;
  color: inherit;
  text-decoration: none;
}

.msg__ref:hover { background: var(--bw-brand-soft); }
.msg__ref b { color: var(--bw-text); font-weight: 600; }

.msg__tools button {
  margin-top: 4px;
  padding: 2px 8px;
  border: none;
  border-radius: 6px;
  background: none;
  color: var(--bw-text-3);
  font-size: 12px;
  cursor: pointer;
}

.msg__tools button:hover { background: var(--bw-brand-soft); color: var(--bw-brand); }

/* 排队：正在回答 / 服务器上还有回答在生成时，后来的问题先在这里等 */
.queue { margin: 0 10px 8px; padding: 8px 10px; font-size: 13px; }
.queue__title { margin: 0 0 6px; color: var(--bw-text-2); }
.queue__notice { margin: 0 0 6px; color: var(--bw-danger); }
.queue__list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; }
.queue__list li {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border-radius: 8px;
  background: var(--bw-brand-soft);
  color: var(--bw-text);
}
.queue__list li span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.queue__list li button { border: 0; background: transparent; color: var(--bw-text-3); cursor: pointer; }
.queue__actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 8px; }
.queue__actions button {
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid var(--bw-line);
  background: var(--bw-card);
  color: var(--bw-text-2);
  font-size: 12px;
  cursor: pointer;
}
.queue__actions .queue__primary { border-color: var(--bw-brand); background: var(--bw-brand); color: #fff; }

.composer {
  margin: 0 10px 10px;
  padding: 9px 11px;
  border-color: var(--bw-line-strong);
  background: var(--bw-card-solid);
  box-shadow: 0 6px 20px -12px rgba(8, 145, 178, 0.32);
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.composer:focus-within { border-color: var(--bw-brand); box-shadow: 0 0 0 3px var(--bw-brand-soft); }

.composer__chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 6px; }

.composer__chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--bw-brand-soft);
  color: var(--bw-brand);
  font-size: 12px;
}

.composer__chip button, .composer__thumb button {
  border: none;
  background: none;
  color: inherit;
  cursor: pointer;
  font-size: 11px;
}

.composer__thumb { position: relative; }
.composer__thumb img { width: 44px; height: 44px; border-radius: 8px; object-fit: cover; }
.composer__thumb button { position: absolute; top: -6px; right: -6px; width: 16px; height: 16px; border-radius: 50%; background: var(--bw-text); color: var(--bw-card); }

.composer__input {
  width: 100%;
  border: none;
  outline: none;
  resize: none;
  background: transparent;
  line-height: 1.6;
}

.composer__bar { display: flex; align-items: center; gap: 6px; }
.composer__scope { max-width: 110px; }
.composer__agent { display: inline-flex; flex: 1; align-items: center; gap: 4px; min-width: 0; }
.composer__agent .bw-select { flex: 1; min-width: 0; }

.composer__icon {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border: none;
  border-radius: 9px;
  background: none;
  color: var(--bw-text-2);
  cursor: pointer;
}

.composer__icon:hover, .composer__icon.is-on { background: var(--bw-brand-soft); color: var(--bw-brand); }

.composer__send {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 30px;
  height: 30px;
  border: none;
  border-radius: 50%;
  background: var(--bw-brand-grad);
  color: #fff;
  cursor: pointer;
  box-shadow: 0 5px 12px -4px rgba(8, 145, 178, 0.72);
  transition: filter 0.15s ease, transform 0.1s ease;
}
.composer__send:hover:not(:disabled) { filter: brightness(1.06); }
.composer__send:active:not(:disabled) { transform: scale(0.95); }

.composer__send:disabled { background: var(--bw-brand-soft-2); color: color-mix(in srgb, var(--bw-brand) 50%, transparent); cursor: default; }
.composer__send.is-stop { background: var(--bw-text); color: var(--bw-card); }
</style>
