/** Text for lenient search: «Ежикова» finds «Ёжикова», «zoe» finds «Zoë», «онил» finds «О’Нил». */
export const searchable = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f'’‘ʼ`´]/g, '').toLocaleLowerCase('ru-RU').trim()
