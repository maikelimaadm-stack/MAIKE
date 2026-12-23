import { useEffect } from 'react';
import { publicarContextoDaTela } from '@/domain/assistente/contextoDaTela';

/** D-PROD-781 — diz ao chat o que está aberto: "põe um campo aqui" fala deste. @param {string} tela @param {string|null} tipo @param {string|null|undefined} id */
export const useAbertoNoChat = (tela, tipo, id) => {
  useEffect(() => {
    if (!tipo || !id) return undefined;
    publicarContextoDaTela({ tela, registro: { tipo: `studio_${tipo}`, id } });
    return () => publicarContextoDaTela(null);
  }, [tela, tipo, id]);
};
