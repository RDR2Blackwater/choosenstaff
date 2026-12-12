import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { claimDisplayId, cloudConfigured, ensureAnonymousSession, getDisplayId } from './cloud'
import App from './App'
import './cloud-gate.css'

export default function CloudGate() {
  const [displayId, setDisplayId] = useState('')
  const [idInput, setIdInput] = useState('')
  const [loading, setLoading] = useState(cloudConfigured)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const connect = async () => {
    setLoading(true)
    setError('')
    try {
      await ensureAnonymousSession()
      const savedId = await getDisplayId()
      if (savedId) setDisplayId(savedId)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '云端连接失败，请稍后重试。')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (cloudConfigured) void Promise.resolve().then(connect)
  }, [])

  const registerId = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const claimed = await claimDisplayId(idInput)
      setDisplayId(claimed)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ID 注册失败，请重试。')
    } finally {
      setSaving(false)
    }
  }

  if (!cloudConfigured) {
    return (
      <main className="auth-screen">
        <section className="auth-panel">
          <p className="eyebrow">CLOUD LINK · NOT CONFIGURED</p>
          <h1>尚未连接云端</h1>
          <p>设置 Supabase 项目环境变量后，才能启用多人实时协作。</p>
          <code>VITE_SUPABASE_URL<br />VITE_SUPABASE_ANON_KEY</code>
          <p className="auth-footnote">只使用 anon / publishable key。切勿将 service-role key 放入前端。</p>
        </section>
      </main>
    )
  }

  if (loading) {
    return <main className="auth-screen"><section className="auth-panel"><p className="eyebrow">CLOUD LINK · CONNECTING</p><h1>正在连接云端…</h1></section></main>
  }

  if (displayId) return <App displayId={displayId} />

  return (
    <main className="auth-screen">
      <section className="auth-panel">
        <div className="auth-mark">CS<span>—</span>01</div>
        <p className="eyebrow">IDENTITY · DEVICE BOUND</p>
        <h1>连接到冒险团</h1>
        <p>输入一个 ID，加入实时共享空间。无需密码。</p>
        <form className="auth-form" onSubmit={(event) => void registerId(event)}>
          <label htmlFor="display-id">你的 ID</label>
          <input
            autoComplete="username"
            autoFocus
            id="display-id"
            maxLength={32}
            onChange={(event) => setIdInput(event.target.value)}
            placeholder="输入唯一 ID"
            required
            value={idInput}
          />
          <button className="button button-primary" disabled={saving} type="submit">
            {saving ? '正在连接…' : '进入共享空间'}
          </button>
        </form>
        {error && <p className="auth-error" role="alert">{error}</p>}
        <p className="auth-footnote">ID 会绑定到此浏览器。清除浏览器数据或更换设备后，无法恢复原 ID。共享资料将保存到云端，登录成员均可编辑。</p>
        <button className="auth-retry" onClick={() => void connect()} type="button">重新连接</button>
      </section>
    </main>
  )
}
