import { describe, expect, it } from 'vitest'
import { isUsableSlug, slugifyInput, suggestSlug, trimSlug } from '@/modules/secret-santa/lib/slug'

describe('slugifyInput', () => {
  it('troca espaços por hífen e tira acentos', () => {
    expect(slugifyInput('Família da Bagunça')).toBe('familia-da-bagunca')
  })

  it('mantém o hífen do fim enquanto digita e junta símbolos repetidos', () => {
    expect(slugifyInput('turma ')).toBe('turma-')
    expect(slugifyInput('a  &  b')).toBe('a-b')
  })

  it('não começa com hífen', () => {
    expect(slugifyInput(' -Natal!')).toBe('natal-')
  })
})

describe('trimSlug', () => {
  it('tira o hífen do fim ao sair do campo', () => {
    expect(trimSlug('turma-')).toBe('turma')
    expect(trimSlug('-a-b--')).toBe('a-b')
  })
})

describe('isUsableSlug', () => {
  it('descarta texto curto ou reservado', () => {
    expect(isUsableSlug('familia')).toBe(true)
    expect(isUsableSlug('oi')).toBe(false)
    expect(isUsableSlug('admin')).toBe(false)
  })
})

describe('suggestSlug', () => {
  it('gera slug pronto a partir do nome do grupo', () => {
    expect(suggestSlug('Família da Bagunça')).toBe('familia-da-bagunca')
  })

  it('corta nomes longos no limite sem deixar hífen solto no fim', () => {
    const slug = suggestSlug('Amigo Secreto da Firma e Amigos do Futebol 2026')
    expect(slug).not.toBeNull()
    expect(slug!.length).toBeLessThanOrEqual(40)
    expect(slug!.endsWith('-')).toBe(false)
  })

  it('devolve null para nomes curtos demais ou reservados', () => {
    expect(suggestSlug('Oi')).toBeNull()
    expect(suggestSlug('Admin')).toBeNull()
  })
})
