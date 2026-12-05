import { useState } from 'react'
import QRCode from 'qrcode'
import { IconPrinter, IconQrcode } from '@tabler/icons-react'
import { api } from '../../api/client'
import { ErrorText } from '../../components/ui'
import { tr } from '../../lib/i18n'

/** Spec 027 (N13): a QR code to stick on the gift. Scanning it marks the gift received. */
export function Handover({ groupId }: { groupId: string }) {
  const [svg, setSvg] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)

  const make = async () => {
    setError(null)
    try {
      const { token } = await api<{ token: string }>(`/groups/${groupId}/handover-code`, { method: 'POST' })
      const url = `${window.location.origin}/claim/${token}`
      setSvg(await QRCode.toString(url, { type: 'svg', margin: 1, color: { dark: '#4A0E22', light: '#FFFFFF' } }))
    } catch (e) {
      setError(e)
    }
  }

  const print = () => {
    const w = window.open('', '_blank', 'width=420,height=520')
    if (!w || !svg) return
    w.document.write(
      `<html><body style="font-family:system-ui;text-align:center;padding:24px"><div style="width:260px;margin:0 auto">${svg}</div>` +
        `<p>${tr('Отсканируй, когда откроешь подарок')}</p><p style="color:#666">SantaMatch</p></body></html>`,
    )
    w.document.close()
    w.focus()
    w.print()
  }

  return (
    <div className="card stack">
      <div className="row">
        <IconQrcode className="accent" />
        <h3 style={{ margin: 0 }}>{tr('QR-код на подарок')}</h3>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        {tr('Наклейте код на подарок. Подопечный отсканирует его, подарок отметится полученным, а ваше имя останется в секрете.')}
      </p>
      {svg ? (
        <>
          <div className="qr" dangerouslySetInnerHTML={{ __html: svg }} />
          <div className="row">
            <button className="btn pine grow" onClick={print}><IconPrinter size={18} /> {tr('Распечатать')}</button>
            <button className="btn ghost" onClick={make}>{tr('Новый код')}</button>
          </div>
          <p className="small muted" style={{ margin: 0 }}>{tr('Новый код отменяет предыдущий.')}</p>
        </>
      ) : (
        <button className="btn ghost block" onClick={make}>{tr('Сделать QR-код')}</button>
      )}
      <ErrorText error={error} />
    </div>
  )
}
