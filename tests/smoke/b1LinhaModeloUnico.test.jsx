/**
 * B1Linha — a peça única de linha do Modelo Base1 do celular.
 * Confere o desenho (nome, valor, controle), o "espelho" do valor digitado (que deixa o texto comprido quebrar) e
 * que SENHA nunca é espelhada (não pode aparecer escrita depois de sair do campo).
 */
import React from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import B1Linha, { B1ValorEscolha } from "../../src/components/cadastro/base1/B1Linha.jsx";
import B1Escolha from "../../src/components/cadastro/base1/B1Escolha.jsx";
import { ContextoDaLinha } from "../../src/lib/base1/contextoDaLinha.js";

describe("B1Linha — a linha única do modelo", () => {
  it("só leitura: nome à esquerda e valor à direita, sem controle", () => {
    const { container } = render(<B1Linha rotulo="Implemento" valor="Grade" />);
    expect(container.querySelector(".b1l .b1l__rot")?.textContent).toBe("Implemento");
    expect(container.querySelector(".b1l .b1l__val .b1l__texto")?.textContent).toBe("Grade");
    expect(container.querySelector(".b1l__ctl")).toBeNull();
    expect(container.querySelector(".b1l")?.tagName).toBe("DIV");
  });

  it("com aoTocar a linha é um botão e mostra o texto de vazio", () => {
    let toques = 0;
    const { container } = render(<B1Linha rotulo="Máquina" obrigatorio valor="" vazio="Escolher" seta="escolher" aoTocar={() => { toques += 1; }} />);
    const linha = /** @type {HTMLElement} */ (container.querySelector("button.b1l"));
    expect(linha).toBeTruthy();
    // o pedido genérico da tela ("Escolher") vira o texto do modelo
    expect(container.querySelector(".b1l__val.is-vazio")?.textContent).toBe("Selecionar");
    expect(container.querySelector(".b1l__req")).toBeTruthy();
    fireEvent.click(linha);
    expect(toques).toBe(1);
  });

  it("valor digitado: fora da digitação aparece o espelho com o texto", () => {
    const { container } = render(
      <B1Linha rotulo="Nome" htmlFor="n">
        <input id="n" type="text" defaultValue="Fazenda Santa Rita do Passa Quatro" />
      </B1Linha>,
    );
    expect(container.querySelector(".b1l.tem-espelho .b1l__espelho")?.textContent).toBe("Fazenda Santa Rita do Passa Quatro");
    fireEvent.input(screen.getByLabelText("Nome"), { target: { value: "Outro nome" } });
    expect(container.querySelector(".b1l__espelho")?.textContent).toBe("Outro nome");
  });

  it("senha nunca é espelhada", () => {
    const { container } = render(
      <B1Linha rotulo="Senha inicial" htmlFor="s">
        <input id="s" type="password" defaultValue="segredo123" />
      </B1Linha>,
    );
    expect(container.querySelector(".b1l__espelho")).toBeNull();
    expect(container.querySelector(".b1l")?.className).not.toContain("tem-espelho");
    expect(container.textContent).not.toContain("segredo123");
    fireEvent.input(screen.getByLabelText("Senha inicial"), { target: { value: "outra456" } });
    expect(container.querySelector(".b1l__espelho")).toBeNull();
    expect(container.textContent).not.toContain("outra456");
  });

  it("descobre sozinha o tipo da linha pelo controle (texto longo e chave)", () => {
    const longo = render(<B1Linha rotulo="Observações"><textarea defaultValue="" /></B1Linha>);
    expect(longo.container.querySelector(".b1l")?.className).toContain("b1l--longo");
    const chave = render(<B1Linha rotulo="Ativo"><button type="button" role="switch" aria-checked="true" /></B1Linha>);
    expect(chave.container.querySelector(".b1l")?.className).toContain("b1l--chave");
  });

  it("erro: marca a linha, mostra o símbolo e a mensagem (visível só quando explica algo)", () => {
    const obrigatorio = render(<B1Linha rotulo="Sigla" erro><input type="text" defaultValue="" /></B1Linha>);
    expect(obrigatorio.container.querySelector(".b1l.is-erro .b1l__alerta")).toBeTruthy();
    expect(obrigatorio.container.querySelector(".b1l__msg")?.className).toContain("is-so-leitor");
    const explicado = render(<B1Linha rotulo="CNPJ" erro="CNPJ inválido"><input type="text" defaultValue="1" /></B1Linha>);
    expect(explicado.container.querySelector(".b1l__msg")?.textContent).toBe("CNPJ inválido");
    expect(explicado.container.querySelector(".b1l__msg")?.className).not.toContain("is-so-leitor");
  });

  it("valor de escolha: vazio mostra 'Selecionar'; com valor a setinha continua (não existe ✕ na linha)", () => {
    const vazio = render(<B1ValorEscolha texto="" />);
    expect(vazio.container.querySelector(".b1l__botao .b1l__texto.is-vazio")?.textContent).toBe("Selecionar");
    expect(vazio.container.querySelector(".b1l__seta")).toBeTruthy();
    // travado e vazio: o mesmo "—" do campo só de leitura, sem setinhas (não convida a tocar)
    const travado = render(<B1ValorEscolha texto="" disabled />);
    expect(travado.container.querySelector(".b1l__botao .b1l__texto.is-vazio")?.textContent).toBe("—");
    expect(travado.container.querySelector(".b1l__seta")).toBeNull();
    const cheio = render(<B1ValorEscolha texto="Sede" />);
    expect(cheio.container.querySelector(".b1l__botao .b1l__texto")?.textContent).toBe("Sede");
    expect(cheio.container.querySelector(".b1l__seta")).toBeTruthy();
    expect(cheio.container.querySelector(".b1l__limpar")).toBeNull();
    // a ação de texto ("Adicionar", da foto): azul, sem setinha
    const acao = render(<B1ValorEscolha acao="Adicionar" />);
    expect(acao.container.querySelector(".b1l__botao.is-acao .b1l__texto")?.textContent).toBe("Adicionar");
    expect(acao.container.querySelector(".b1l__seta")).toBeNull();
  });

  it("limpar é por dentro da lista: 'Limpar seleção' só no campo opcional que já tem valor", () => {
    const opcoes = [{ id: "a", rotulo: "Sede" }, { id: "b", rotulo: "Retiro" }];
    let limpou = 0;
    let fechou = 0;
    const abrir = (/** @type {Record<string, any>} */ extra, obrigatorio = false) =>
      render(
        <ContextoDaLinha.Provider value={{ obrigatorio }}>
          <B1Escolha aberto onFechar={() => { fechou += 1; }} ancora={() => null} titulo="Setor" opcoes={opcoes} onEscolher={() => {}} testId="setor" {...extra} />
        </ContextoDaLinha.Provider>,
      );
    // opcional com valor: é a primeira linha da lista; tocar limpa e fecha
    const comValor = abrir({ valor: "a", aoLimpar: () => { limpou += 1; } });
    const linhas = [...comValor.baseElement.querySelectorAll('[data-testid="setor-lista"] [role="option"]')];
    expect(linhas[0].textContent).toBe("Limpar seleção");
    expect(linhas[0].className).toContain("b1l--limpar");
    fireEvent.click(linhas[0]);
    expect([limpou, fechou]).toEqual([1, 1]);
    comValor.unmount();
    // sem valor não há o que limpar; campo obrigatório não limpa; quem não passa `aoLimpar` não oferece
    for (const extra of [{ valor: null, aoLimpar: () => {} }, { valor: "a" }]) {
      const tela = abrir(extra);
      expect(tela.baseElement.querySelector(".b1l--limpar")).toBeNull();
      tela.unmount();
    }
    const obrigatorio = abrir({ valor: "a", aoLimpar: () => {} }, true);
    expect(obrigatorio.baseElement.querySelector(".b1l--limpar")).toBeNull();
    obrigatorio.unmount();
    // a tela pode trocar o texto ("Sem pasto")
    const outroTexto = abrir({ valor: "a", aoLimpar: () => {}, textoLimpar: "Sem pasto" });
    expect(outroTexto.baseElement.querySelector(".b1l--limpar")?.textContent).toBe("Sem pasto");
  });

  it("número decimal com unidade no nome: a unidade sai do nome e fica ao lado do valor ('0,00 kg')", () => {
    const peso = render(<B1Linha rotulo="Peso médio (kg)" htmlFor="p"><input id="p" type="text" inputMode="decimal" defaultValue="" /></B1Linha>);
    expect(peso.container.querySelector(".b1l__nome")?.textContent).toBe("Peso médio");
    expect(peso.container.querySelector(".b1l__espelho")?.textContent).toBe("0,00");
    expect(peso.container.querySelector(".b1l__unid")?.textContent).toBe("kg");
    // número inteiro e dinheiro ficam com o nome inteiro
    const dias = render(<B1Linha rotulo="Carência (dias)"><input type="number" defaultValue="" /></B1Linha>);
    expect(dias.container.querySelector(".b1l__nome")?.textContent).toBe("Carência (dias)");
    expect(dias.container.querySelector(".b1l__espelho")?.textContent).toBe("Digitar");
    expect(dias.container.querySelector(".b1l__unid")).toBeNull();
    const valor = render(<B1Linha rotulo="Valor (R$)"><input type="text" inputMode="decimal" defaultValue="" /></B1Linha>);
    expect(valor.container.querySelector(".b1l__nome")?.textContent).toBe("Valor (R$)");
    expect(valor.container.querySelector(".b1l__unid")).toBeNull();
    // a linha de item diz a unidade (o nome é a categoria): o vazio é "0,00", nunca o número de exemplo da tela
    const item = render(<B1Linha tipo="item" rotulo="Boi 25 a 36 meses" unidade="kg"><input type="number" inputMode="decimal" step="0.1" placeholder="460" defaultValue="" /></B1Linha>);
    expect(item.container.querySelector(".b1l__espelho")?.textContent).toBe("0,00");
    expect(item.container.querySelector(".b1l__unid")?.textContent).toBe("kg");
  });

  it("Observações: 'Recolher' à direita do nome; recolhida mostra a contagem e 'Expandir'; tocar na linha abre", () => {
    const { container } = render(<B1Linha rotulo="Observações"><textarea defaultValue="abc" maxLength={500} /></B1Linha>);
    const linha = /** @type {HTMLElement} */ (container.querySelector(".b1l"));
    expect(linha.className).toContain("b1l--longo");
    const acao = () => /** @type {HTMLElement} */ (container.querySelector(".b1l__cabeca .b1l__recolher"));
    expect(acao().textContent).toBe("Recolher");
    expect(container.querySelector(".b1l__conta")?.textContent).toBe("3 / 500");
    fireEvent.click(acao());
    expect(linha.className).toContain("is-recolhido");
    expect(acao().textContent).toBe("Expandir");
    expect(container.querySelector(".b1l__rot .b1l__det")?.textContent).toBe("3 / 500");
    // o texto continua lá
    expect(/** @type {HTMLTextAreaElement} */ (container.querySelector("textarea")).value).toBe("abc");
    fireEvent.click(/** @type {HTMLElement} */ (container.querySelector(".b1l__nome")));
    expect(linha.className).not.toContain("is-recolhido");
    // com erro a linha fica aberta: no lugar da ação, o símbolo de atenção
    const comErro = render(<B1Linha rotulo="Observações" erro="Explique o motivo"><textarea defaultValue="" /></B1Linha>);
    expect(comErro.container.querySelector(".b1l__recolher")).toBeNull();
    expect(comErro.container.querySelector(".b1l__cabeca .b1l__alerta")).toBeTruthy();
  });

  it("data e hora sem valor dizem 'Selecionar' (o formato só aparece para quem vai digitar)", () => {
    const vazia = render(<B1Linha rotulo="Prazo previsto"><input type="date" defaultValue="" /></B1Linha>);
    expect(vazia.container.querySelector(".b1l")?.className).toContain("is-data-vazia");
    expect(vazia.container.querySelector(".b1l__dica-data")?.textContent).toBe("Selecionar");
    const cheia = render(<B1Linha rotulo="Prazo previsto"><input type="date" defaultValue="2026-12-16" /></B1Linha>);
    expect(cheia.container.querySelector(".b1l__dica-data")).toBeNull();
    const travada = render(<B1Linha rotulo="Prazo previsto"><input type="time" defaultValue="" disabled /></B1Linha>);
    expect(travada.container.querySelector(".b1l__dica-data")?.textContent).toBe("—");
  });

  it("tocar no nome abre a escolha uma vez só: quando o nome não aponta para o campo, a linha leva; quando aponta, o nome leva", () => {
    let solto = 0;
    const semAlvo = render(
      <B1Linha rotulo="Setor" htmlFor="campo-que-nao-existe">
        <B1ValorEscolha texto="" onClick={() => { solto += 1; }} />
      </B1Linha>,
    );
    fireEvent.click(/** @type {HTMLElement} */ (semAlvo.container.querySelector(".b1l__rot")));
    expect(solto).toBe(1);

    let ligado = 0;
    const comAlvo = render(
      <B1Linha rotulo="Estado" htmlFor="campo-estado">
        <B1ValorEscolha id="campo-estado" texto="" onClick={() => { ligado += 1; }} />
      </B1Linha>,
    );
    fireEvent.click(/** @type {HTMLElement} */ (comAlvo.container.querySelector("label.b1l__rot")));
    expect(ligado).toBe(1);
  });
});
