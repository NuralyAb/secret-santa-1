import { Link } from 'react-router-dom'
import {
  IconBarcode,
  IconChartBar,
  IconCheckupList,
  IconEyeOff,
  IconMessageOff,
  IconShieldLock,
  IconStar,
  IconUsersGroup,
} from '@tabler/icons-react'
import { TopBar } from '../components/ui'
import { LangSwitch } from '../components/brand/LangSwitch'
import { tr } from '../lib/i18n'

/** How anonymity is kept, in plain words: each point is a rule in specs/constitution.md and is tested. */
const POINTS = [
  {
    icon: IconEyeOff,
    title: 'Пару знает только Санта',
    text: 'Жеребьевка проходит на сервере. Кому вы дарите, видите только вы: ни организатор, ни получатель, ни другие участники этого не узнают.',
  },
  {
    icon: IconMessageOff,
    title: 'У сообщений нет автора',
    text: 'В анонимном чате сообщение хранится без id отправителя, только с ролью: Санта или подопечный.',
  },
  {
    icon: IconChartBar,
    title: 'Организатор видит только числа',
    text: 'Сколько подарков куплено и получено, сколько под угрозой. Ни одной пары, даже если организатор сам спасает чей-то подарок.',
  },
  {
    icon: IconShieldLock,
    title: 'Проверка перед отправкой',
    text: 'Если Санта случайно напишет имя, подпись, телефон или ссылку, мы предупредим до отправки.',
  },
  {
    icon: IconBarcode,
    title: 'QR-код и доставка без имени',
    text: 'На подарке и в треке доставки нет имени Санты.',
  },
  {
    icon: IconStar,
    title: 'Оценки и значки не выдают пары',
    text: 'У оценки нет автора, Санта ставит только звезды и готовые метки. Значки участников видны другим только после раскрытия.',
  },
  {
    icon: IconUsersGroup,
    title: 'Раскрытие только по решению группы',
    text: 'Имена откроются в день вручения и только если за это проголосует больше половины группы.',
  },
  {
    icon: IconCheckupList,
    title: 'Проверено тестами',
    text: 'Автоматический тест от имени каждого участника обходит все запросы приложения и проверяет, что никто не узнает своего Санту.',
  },
]

export default function Anonymity() {
  return (
    <>
      <TopBar title={tr('Анонимность')} back={true} right={<LangSwitch />} />
      <div className="hero">
        <h2>{tr('Почему никто не узнает, кто ваш Санта')}</h2>
        <p style={{ margin: 0 }}>{tr('Тайный Санта работает, только пока тайна настоящая. Вот как мы ее храним.')}</p>
      </div>
      <div className="stack">
        {POINTS.map((p) => (
          <div className="card row" key={p.title} style={{ alignItems: 'flex-start', gap: 14 }}>
            <p.icon size={26} className="accent" style={{ flex: 'none', marginTop: 2 }} />
            <div>
              <h3 style={{ margin: '0 0 4px' }}>{tr(p.title)}</h3>
              <div className="small muted">{tr(p.text)}</div>
            </div>
          </div>
        ))}
      </div>
      <Link className="btn primary block" style={{ marginTop: 16 }} to="/">{tr('На главную')}</Link>
    </>
  )
}
