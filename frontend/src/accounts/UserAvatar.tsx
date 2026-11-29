import type { CurrentUser } from '../api/contracts'
import { userInitial } from './accountState'

/** Round avatar for curators and the owner: their photo, or the first letter of the name. */
export default function UserAvatar({ user, size = 34 }: { user: Pick<CurrentUser, 'login' | 'display_name' | 'photo'>; size?: number }) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.38) }
  return user.photo
    ? <img className="user-avatar" src={user.photo} alt="" width={size} height={size} style={style}/>
    : <span className="user-avatar user-avatar-letter" aria-hidden="true" style={style}>{userInitial(user)}</span>
}
