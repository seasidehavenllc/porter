export const schema = { words: 'text', done: 'bool', error: 'text', total: 'u32' }
export const job = { sql: ['INSERT INTO notes(words) VALUES ({words})', 'SELECT count(*) AS total FROM notes'] }
