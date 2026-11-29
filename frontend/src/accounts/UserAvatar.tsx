import { useEffect } from 'react'
import type { CurrentUser } from '../api/contracts'
import { avatarUrl, rememberAvatar } from '../avatarCache'
import { userInitial } from './accountState'

/** Round avatar for curators and the owner: their photo, or the first letter of the name. */
export default function UserAvatar({ user, size = 34 }: { user: Pick<CurrentUser, 'login' | 'display_name' | 'photo'> & { id?: string }; size?: number }) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.38) }
  const src = avatarUrl(user.photo ?? '')
  useEffect(() => { if (user.id) rememberAvatar(`user:${user.id}`, user.photo ?? '') }, [user.id, user.photo])
  return src
    ? <img className="user-avatar" src={src} alt="" width={size} height={size} style={style}/>
    : <span className="user-avatar user-avatar-letter" aria-hidden="true" style={style}>{userInitial(user)}</span>
}
