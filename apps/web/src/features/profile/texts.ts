// Russian copy. Structure keeps kk / en easy to add (spec 009, constitution 6.1).
// No emoji, arrow symbols or long dashes in UI copy (constitution 6.2).

export const QUESTION_TEXT: Record<string, { title: string; hint?: string; options: Record<string, string> }> = {
  weekend: {
    title: 'Идеальный зимний выходной',
    options: { plaid: 'Плед и сериал', mountains: 'Горы и каток', concert: 'Выставка или концерт', party: 'Домашняя вечеринка' },
  },
  surprise: {
    title: 'Тебе дарят подарок не из вишлиста. Реакция?',
    options: { love: 'Радуюсь сюрпризу', depends: 'Зависит от подарка', polite: 'Вежливо улыбаюсь' },
  },
  value: {
    title: 'Что для тебя ценнее?',
    options: { daily: 'Вещь, которой пользуешься каждый день', keep: 'Вещь, которую хранишь годами' },
  },
  dream: {
    title: 'Подарок мечты скорее',
    options: { gadget: 'Гаджет', book_art: 'Книга или арт', ticket: 'Билет куда-то', cozy: 'Вкусное и уютное' },
  },
  joke: {
    title: 'Шуточный подарок',
    options: { love: 'Обожаю', useful: 'Если он еще и полезный', no: 'Лучше не надо' },
  },
  style: {
    title: 'Твой стиль',
    hint: 'До 3 вариантов',
    options: {
      minimal: 'Минимализм', bright: 'Ярко', vintage: 'Винтаж', sport: 'Спорт',
      cozy: 'Уют', tech: 'Техно', handmade: 'Ручная работа',
    },
  },
  interests: {
    title: 'Что тебе интересно',
    hint: 'До 5 вариантов',
    options: {
      games: 'Игры', coffee: 'Кофе', tea: 'Чай', sport: 'Спорт', music: 'Музыка', cooking: 'Кулинария',
      travel: 'Путешествия', plants: 'Растения', anime: 'Аниме', books: 'Книги', art: 'Искусство',
      movies: 'Кино', tech: 'Технологии', fashion: 'Мода', pets: 'Животные', photo: 'Фото',
    },
  },
  evening: {
    title: 'Свободный вечер ты скорее проводишь',
    options: { alone: 'Один, в тишине', people: 'С людьми' },
  },
  taboo: {
    title: 'Что точно не дарить',
    hint: 'Можно выбрать несколько',
    options: {
      cosmetics: 'Косметика', sweets: 'Сладкое', alcohol: 'Алкоголь', souvenirs: 'Сувениры',
      clothes: 'Одежда', candles: 'Свечи', books: 'Книги', toys: 'Игрушки',
    },
  },
  memorable: {
    title: 'Подарок, который тебе запомнился',
    hint: 'Необязательно. Санте это очень поможет',
    options: {},
  },
}

export const AXIS_TEXT: Record<string, [string, string]> = {
  utility: ['Практичное', 'Со смыслом'],
  format: ['Вещь', 'Впечатление'],
  surprise: ['По вишлисту', 'Удиви меня'],
  energy: ['Уют и дом', 'Активность'],
  style: ['Классика', 'Новинки'],
  humor: ['Серьезно', 'С юмором'],
}

export const ARCHETYPE_TEXT: Record<string, string> = {
  practical: 'Ценит вещи, которые реально пригодятся. Лучший подарок полезен каждый день.',
  aesthete: 'Обращает внимание на красоту и детали. Важны качество, стиль и подача.',
  experience: 'Эмоции важнее вещей. Билет, мастер-класс или поездка порадуют больше предмета.',
  cozy: 'Любит дом и тепло. Пледы, чай, свечи и все, что делает вечер уютнее.',
  techie: 'Следит за новинками. Гаджеты и умные вещи попадут в точку.',
  sentimental: 'Ценит смысл и память. Подарок с историей и личной подписью тронет больше дорогого.',
  adventurer: 'Любит движение и новое. Все для улицы, поездок и активного отдыха.',
  social: 'Душа компании. Игры и подарки, которыми можно поделиться с друзьями, будут кстати.',
}

export const TABOO_LABEL = QUESTION_TEXT.taboo.options
export const INTEREST_LABEL = QUESTION_TEXT.interests.options

export const STATUS_TEXT: Record<string, string> = {
  open: 'Идет набор',
  drawn: 'Жеребьевка прошла',
  revealed: 'Пары раскрыты',
}
