const statuses = ['ready', 'running', 'paused', 'completed'];
const modes = ['focus', 'break'];
const languages = ['en', 'zh-CN'];
const id = value => typeof value === 'string' && value.length > 0 && value.length <= 160;
const number = (value, max, min = 0) => Number.isFinite(value) && value >= min && value <= max;
const duration = (value, max) => Number.isInteger(value) && number(value, max, 1);

function projection(input) {
  const t = input?.timer;
  if (!languages.includes(input?.language) || !id(t?.id) || !modes.includes(t.mode) || !statuses.includes(t.status)
    || !number(t.total, 180 * 60_000, 60_000) || !number(t.remaining, t.total)
    || !(t.status === 'running' ? number(t.deadline, 1e14) : t.deadline === null)
    || !duration(input.focusMinutes, 180)) return;
  const { mode, status, total, remaining, deadline } = t;
  return { timer: { id: t.id, mode, status, total, remaining, deadline }, language: input.language, focusMinutes: input.focusMinutes };
}

function intent(input, current) {
  if (!current || !input) return;
  if (input.type === 'primary') {
    if (input.expected?.id !== current.id || input.expected?.status !== current.status) return;
    return { type: 'primary', expected: { id: current.id, status: current.status } };
  }
  if (input.id !== current.id || input.status !== current.status) return;
  if (input.type === 'mode' && modes.includes(input.mode)) return { type: 'mode', mode: input.mode, id: current.id, status: current.status };
  if (['reset', 'skip', 'end'].includes(input.type)) return { type: input.type, id: current.id, status: current.status };
}

module.exports = { projection, intent };
