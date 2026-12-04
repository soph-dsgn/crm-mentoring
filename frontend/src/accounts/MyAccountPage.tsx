import { useEffect, useState } from 'react'
import { CameraIcon as Camera, KeyIcon as Key, SignOutIcon as SignOut, TrashIcon as Trash } from '@phosphor-icons/react'
import { imageFromFile } from '../Avatar'
import UserAvatar from './UserAvatar'
import type { CurrentUser, UserPreferences } from '../api/contracts'
import DateField from '../DateField'
import { authApi } from '../api/auth'
import { ownerRequestsApi } from '../api/ownerRequests'
import { accountErrorMessage, userLabel } from './accountState'

export default function MyAccountPage({ user, groupCount, onSaved, onChangePassword, onLogout }: {
  user: CurrentUser
  groupCount: number
  onSaved: () => Promise<void>
  onChangePassword: () => void
  onLogout: () => void
}) {
  const [name, setName] = useState(user.display_name ?? '')
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null)
  useEffect(() => setName(user.display_name ?? ''), [user.display_name])
  const [thanks, setThanks] = useState<number | null>(null)
  useEffect(() => {
    if (user.is_owner) return
    const controller = new AbortController()
    ownerRequestsApi.myThanks(controller.signal).then(result => setThanks(result.count)).catch(() => undefined)
    return () => controller.abort()
  }, [user.is_owner])
  const unchanged = name.trim() === (user.display_name ?? '')
  const [photoPending, setPhotoPending] = useState(false)
  const savePhoto = async (file?: File | null) => {
    if (photoPending) return
    setPhotoPending(true); setMessage(null)
    try {
      const photo = file ? await imageFromFile(file) : ''
      await authApi.updateMe({ photo }); await onSaved()
      setMessage({ kind: 'success', text: file ? 'Фото обновлено' : 'Фото удалено' })
    } catch (error) { setMessage({ kind: 'error', text: error instanceof Error && !('status' in error) ? error.message : accountErrorMessage(error) }) }
    finally { setPhotoPending(false) }
  }

  const preferences: UserPreferences = { effects: true, greeting: true, weekly_summary: true, ...user.preferences }
  const [settingsPending, setSettingsPending] = useState(false)
  const [birthDraft, setBirthDraft] = useState(user.birth_date ?? '')
  useEffect(() => setBirthDraft(user.birth_date ?? ''), [user.birth_date])
  const [settingsMessage, setSettingsMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null)
  const saveSettings = async (changes: { birth_date?: string | null; preferences?: Partial<UserPreferences> }, done: string) => {
    if (settingsPending) return
    setSettingsPending(true); setSettingsMessage(null)
    try { await authApi.updateMe(changes); await onSaved(); setSettingsMessage({ kind: 'success', text: done }) }
    catch (error) { setSettingsMessage({ kind: 'error', text: accountErrorMessage(error) }) }
    finally { setSettingsPending(false) }
  }
  const toggles: [Exclude<keyof UserPreferences, 'focus'>, string, string][] = [
    ['effects', 'Праздничные эффекты', 'Конфетти, искры, пасхалки и декоративная анимация. Если в системе включено «Уменьшить движение», они не проигрываются'],
    ['greeting', 'Приветствие', 'Строка «Доброе утро» с главным на сегодня в «Моём дне»'],
    ['weekly_summary', 'Итоги недели', 'Карточка по понедельникам: принятые ДЗ, переходы этапов, закрытые задачи'],
  ]

  const save = async () => {
    if (pending || unchanged) return
    setPending(true); setMessage(null)
    try { await authApi.updateMe({ display_name: name.trim() }); await onSaved(); setMessage({ kind: 'success', text: 'Имя сохранено' }) }
    catch (error) { setMessage({ kind: 'error', text: accountErrorMessage(error) }) }
    finally { setPending(false) }
  }

  return <div className="my-account">
    <div className="page-heading"><div><h1>Мой профиль</h1><p>Как вас видят коллеги и как вы входите в «Кураторскую»</p></div></div>
    <section className="surface my-account-card">
      <div className="my-account-identity"><UserAvatar user={user} size={64}/><div><h2>{userLabel(user)}</h2><p>{user.is_owner ? 'Владелец' : 'Куратор'} · логин {user.login}</p><div className="my-account-photo-actions"><label className="btn secondary"><Camera size={16}/> {photoPending ? 'Загружаем…' : user.photo ? 'Заменить фото' : 'Загрузить фото'}<input type="file" accept="image/jpeg,image/png" hidden disabled={photoPending} onChange={event => { void savePhoto(event.target.files?.[0]); event.target.value = '' }}/></label>{user.photo && <button className="btn danger" disabled={photoPending} onClick={() => void savePhoto(null)}><Trash size={15}/> Удалить фото</button>}</div></div></div>
      <form className="my-account-form" onSubmit={event => { event.preventDefault(); void save() }}>
        <label className="field"><span>Имя</span><input maxLength={120} value={name} onChange={event => { setName(event.target.value); setMessage(null) }} placeholder="Имя или имя и фамилия"/><small>Показывается в шапке и в списке кураторов. Можно оставить пустым — тогда будет виден логин</small></label>
        <button className="btn dark" disabled={pending || unchanged}>{pending ? 'Сохраняем…' : 'Сохранить'}</button>
        {message && <p className={message.kind === 'error' ? 'dialog-error' : 'my-account-success'} role={message.kind === 'error' ? 'alert' : 'status'}>{message.text}</p>}
      </form>
      <div className="account-facts"><div><span>Роль</span><strong>{user.is_owner ? 'Владелец' : 'Куратор'}</strong></div><div><span>Мои группы</span><strong>{groupCount}</strong></div>{thanks !== null && <div className="account-thanks"><span>Спасибо от Ани</span><strong>{thanks}{thanks > 0 ? ' 🙏' : ''}</strong></div>}<div><span>Логин</span><strong>{user.login}</strong></div></div>
      <div className="my-account-actions"><button className="btn secondary" onClick={onChangePassword}><Key size={16}/> Сменить пароль</button><button className="btn secondary" onClick={onLogout}><SignOut size={16}/> Выйти</button></div>
    </section>
    <section className="surface my-account-card my-account-settings" aria-labelledby="my-account-delight">
      <h2 id="my-account-delight">Приятные мелочи</h2>
      <div className="my-account-toggles">{toggles.map(([key, label, hint]) => <label key={key} className="my-account-toggle">
        <input type="checkbox" role="switch" checked={preferences[key]} disabled={settingsPending} onChange={event => void saveSettings({ preferences: { [key]: event.target.checked } }, event.target.checked ? `«${label}» включено` : `«${label}» выключено`)}/>
        <span><strong>{label}</strong><small>{hint}</small></span>
      </label>)}</div>
      <div className="field my-account-birthday"><label htmlFor="my-account-birth-date">День рождения</label>
        <div className="my-account-birthday-row"><DateField id="my-account-birth-date" disabled={settingsPending} value={birthDraft} onChange={setBirthDraft}/>
          <button type="button" className="btn secondary" disabled={settingsPending || birthDraft === (user.birth_date ?? '')} onClick={() => void saveSettings({ birth_date: birthDraft || null }, birthDraft ? 'День рождения сохранён' : 'День рождения удалён')}>Сохранить</button></div>
        <small>В этот день коллеги увидят поздравление. Год никому не показывается</small></div>
      {settingsMessage && <p className={settingsMessage.kind === 'error' ? 'dialog-error' : 'my-account-success'} role={settingsMessage.kind === 'error' ? 'alert' : 'status'}>{settingsMessage.text}</p>}
    </section>
  </div>
}
