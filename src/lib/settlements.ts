import { formatDateTimeID, formatRupiah } from "./constants";

export interface SettlementParticipant {
  user_id: number;
  name: string;
  motor_type: string;
}

export interface SettlementExpense {
  id: number;
  title: string;
  amount: number;
  paid_by: number;
  payer_name: string;
  created_at: string | Date;
}

export interface ParticipantBalance {
  user_id: number;
  name: string;
  motor_type: string;
  paid: number;
  share: number;
  net: number;
}

export interface SettlementTransfer {
  from_user_id: number;
  from_name: string;
  to_user_id: number;
  to_name: string;
  amount: number;
}

export interface SettlementSummary {
  total_amount: number;
  participant_count: number;
  per_person_share: number;
  balances: ParticipantBalance[];
  transfers: SettlementTransfer[];
}

export function calculateSettlement(
  participants: SettlementParticipant[],
  expenseList: SettlementExpense[]
): SettlementSummary {
  const totalAmount = expenseList.reduce((sum, item) => sum + item.amount, 0);
  const participantCount = participants.length;
  const exactShare = participantCount > 0 ? totalAmount / participantCount : 0;
  const perPersonShare = participantCount > 0 ? Math.ceil(exactShare) : 0;

  const paidMap = new Map<number, number>();
  for (const exp of expenseList) {
    paidMap.set(exp.paid_by, (paidMap.get(exp.paid_by) ?? 0) + exp.amount);
  }

  const balances: ParticipantBalance[] = participants.map((participant) => {
    const paid = paidMap.get(participant.user_id) ?? 0;
    const net = Math.round(paid - exactShare);
    return {
      user_id: participant.user_id,
      name: participant.name,
      motor_type: participant.motor_type,
      paid,
      share: perPersonShare,
      net,
    };
  });

  const debtors = balances
    .filter((b) => b.net < -1)
    .map((b) => ({ user_id: b.user_id, name: b.name, amount: Math.abs(b.net) }))
    .sort((a, b) => b.amount - a.amount);

  const creditors = balances
    .filter((b) => b.net > 1)
    .map((b) => ({ user_id: b.user_id, name: b.name, amount: b.net }))
    .sort((a, b) => b.amount - a.amount);

  const transfers: SettlementTransfer[] = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i];
    const creditor = creditors[j];
    const settleAmount = Math.min(debtor.amount, creditor.amount);

    if (settleAmount > 0) {
      transfers.push({
        from_user_id: debtor.user_id,
        from_name: debtor.name,
        to_user_id: creditor.user_id,
        to_name: creditor.name,
        amount: settleAmount,
      });
    }

    debtor.amount -= settleAmount;
    creditor.amount -= settleAmount;

    if (debtor.amount <= 1) i += 1;
    if (creditor.amount <= 1) j += 1;
  }

  return {
    total_amount: totalAmount,
    participant_count: participantCount,
    per_person_share: perPersonShare,
    balances,
    transfers,
  };
}

export function buildExpenseWhatsAppText(
  tour: { title: string; tour_code: string; destination: string; date: string | Date },
  summary: SettlementSummary,
  expenseList: SettlementExpense[]
): string {
  const lines: string[] = [
    `*REKAP PATUNGAN LUDO TOURING*`,
    `Acara: ${tour.title} (${tour.tour_code})`,
    `Tujuan: ${tour.destination}`,
    `Tanggal: ${formatDateTimeID(tour.date)}`,
    ``,
    `*Ringkasan Biaya:*`,
    `- Total Pengeluaran: ${formatRupiah(summary.total_amount)}`,
    `- Jumlah Peserta: ${summary.participant_count} rider`,
    `- Patungan Rata/Orang: ${formatRupiah(summary.per_person_share)}`,
  ];

  if (expenseList.length > 0) {
    lines.push("", "*Rincian Nota:*");
    for (const item of expenseList) {
      lines.push(`- ${item.title}: ${formatRupiah(item.amount)} (talangan ${item.payer_name})`);
    }
  }

  if (summary.transfers.length > 0) {
    lines.push("", "*Instruksi Pelunasan (Transfer):*");
    for (const tr of summary.transfers) {
      lines.push(`- ${tr.from_name} -> ${tr.to_name}: ${formatRupiah(tr.amount)}`);
    }
  } else if (summary.total_amount > 0) {
    lines.push("", "Semua patungan sudah lunas / impas.");
  }

  lines.push("", "Dikirim dari Ludo Touring (https://ludo-touring.vercel.app)");
  return lines.join("\n");
}

export function buildSosWhatsAppText(params: {
  tourTitle: string;
  tourCode: string;
  riderName: string;
  motorType: string;
  phone: string;
  sosMessage: string;
  lat: number | null;
  lng: number | null;
}): string {
  const mapLink =
    params.lat !== null && params.lng !== null
      ? `https://www.google.com/maps?q=${params.lat},${params.lng}`
      : "Koordinat GPS belum terkunci";

  return [
    `*DARURAT / SOS LUDO TOURING*`,
    `Touring: ${params.tourTitle} (${params.tourCode})`,
    `Rider: ${params.riderName} (${params.motorType})`,
    `No. HP: ${params.phone}`,
    `Kendala: *${params.sosMessage}*`,
    `Lokasi Peta: ${mapLink}`,
    ``,
    `Mohon bantuan Sweeper / Safety Officer terdekat!`,
  ].join("\n");
}
