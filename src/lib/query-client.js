import { QueryClient } from '@tanstack/react-query';


export const queryClientInstance = new QueryClient({
	defaultOptions: {
		queries: {
			refetchOnWindowFocus: false,
			retry: 1,
			// D-PROD-301: sem internet a leitura RODA (lê do celular: cache do mapa, leituras
			// guardadas, entidades). Com o padrão ('online') o React Query pausava toda consulta
			// sem sinal: o detalhe do depósito ficava "carregando"/zerado até a internet voltar.
			networkMode: 'always',
		},
		mutations: {
			// D-PROD-387: as gravações também RODAM sem internet. No padrão ('online') o React Query PAUSAVA a gravação
			// assim que o celular avisava que perdeu a rede (modo avião) e só a soltava quando a internet voltava: a tela
			// ficava "Salvando…" para sempre e a fila do aparelho (que guarda a tarefa, o ponto, a foto) nem era chamada.
			// Agora quem decide é a gravação: o que tem fila guarda no celular; o que só vai com internet recusa com aviso.
			networkMode: 'always',
		},
	},
});

/** Limpa cache React Query entre sessões (logout / troca de identidade). */
export const resetAppQueryCache = () => {
	queryClientInstance.cancelQueries();
	queryClientInstance.clear();
};