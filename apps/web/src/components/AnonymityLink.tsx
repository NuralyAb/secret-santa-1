import { Link } from 'react-router-dom'
import { IconShieldLock } from '@tabler/icons-react'
import { tr } from '../lib/i18n'

/** A link to /anonymity (pages/Anonymity), for the landing, the group screen and the chat. */
export function AnonymityLink({ className = 'small' }: { className?: string }) {
  return (
    <Link className={`anon-link ${className}`} to="/anonymity">
      <IconShieldLock size={16} /> {tr('Почему никто не узнает, кто ваш Санта')}
    </Link>
  )
}
