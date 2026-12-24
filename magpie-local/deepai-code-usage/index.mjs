// DeepAI Code 的套餐窗口：magpie 的 Usage 页要的积分卡，数据来自本机网关
// GET http://127.0.0.1:10087/v1/theos → { theos: { balance, granted, refresh_at } }
// 免费账号每天 250 积分，余额归零后按 refresh_at 刷新。
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

const PROVIDER = "deepai-code"
const GATEWAY = "http://127.0.0.1:10087/v1"
const DAILY = 250

// 网关 key 优先取 magpie 里这个 provider 已存的，其次环境变量
function gatewayKey() {
  if (process.env.DEEPAI_CODE_KEY) return process.env.DEEPAI_CODE_KEY
  try {
    const raw = JSON.parse(readFileSync(join(homedir(), ".config/magpie/providers.json"), "utf8"))
    const list = Array.isArray(raw) ? raw : raw.providers || Object.values(raw)
    const hit = (Array.isArray(list) ? list : Object.values(list)).find(
      (p) => p && (p.id === PROVIDER || p.ID === PROVIDER),
    )
    return hit?.key || hit?.Key || ""
  } catch {
    return ""
  }
}

export const DeepAICodeAuthPlugin = async () => ({
  auth: {
    provider: PROVIDER,
    single: true,
    async usage(getAuth) {
      let key = ""
      try {
        const auth = await getAuth()
        key = auth?.key || auth?.access || ""
      } catch {}
      key = key || gatewayKey()
      if (!key) return { error: "没有网关 key：先给 deepai-code 配一个", signIn: "kept" }
      let body
      try {
        const r = await fetch(`${GATEWAY}/theos`, {
          headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
        })
        if (!r.ok) return { error: `网关回了 ${r.status}`, signIn: "kept" }
        body = await r.json()
      } catch (e) {
        return { error: `连不上本机网关：${e?.message || e}`, signIn: "kept" }
      }
      const bal = Number(body?.theos?.balance ?? NaN)
      if (!Number.isFinite(bal)) return { error: "网关没给 theos.balance", signIn: "kept" }
      const used = Math.max(0, DAILY - bal)
      const resetsAt = body?.theos?.refresh_at
      return {
        plan: "Free plan",
        windows: [
          {
            name: "积分",
            used: (100 * used) / DAILY,
            display: `${used.toFixed(0)} / ${DAILY}`,
            amount: used,
            limit: DAILY,
            unit: "积分",
            ...(resetsAt ? { resetsAt } : {}),
          },
          { name: "剩余积分", balance: bal, display: `${bal.toFixed(0)} 积分`, unit: "积分", aside: true },
        ],
        signIn: "kept",
      }
    },
  },
})
