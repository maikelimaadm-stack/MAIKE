import React from "react";
import { dataNaTela } from "@/lib/regional/formato";

const formatDateBR = (value) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return dataNaTela(date);
};

export default function TarefaResumoVisual({ status, prioridade, prazo }) {
  return null;















}