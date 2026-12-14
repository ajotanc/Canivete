import { LIMITS, RESERVED_SLUGS } from '../constants'

/** Vale para enviar? Texto curto demais ou reservado é descartado em vez de dar erro. */
export function isUsableSlug(value: string): boolean {
  return value.length >= LIMITS.slugMin && !RESERVED_SLUGS.has(value)
}

/** Gera um slug pronto a partir do nome do grupo (cortado no limite), ou null se não for aproveitável. */
export function suggestSlug(value: string): string | null {
  const candidate = trimSlug(slugifyInput(value).slice(0, LIMITS.slugMax))
  return isUsableSlug(candidate) ? candidate : null
}

/** Tira os hífens das pontas (o do fim aparece enquanto a pessoa digita um espaço). */
export function trimSlug(value: string): string {
  return value.replace(/^-+|-+$/g, '')
}

/**
 * Ajusta o endereço enquanto a pessoa digita: sem acento, minúsculas, e espaços ou símbolos viram "-".
 * Mantém o "-" do fim, porque a pessoa ainda está digitando; `trimSlug` o tira ao sair do campo.
 */
export function slugifyInput(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
}
