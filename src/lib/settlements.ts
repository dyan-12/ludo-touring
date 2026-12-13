import { formatDateTimeID, formatRupiah } from "./constants";

export interface SettlementParticipant {
  user_id: number;
  name: string;
  motor_type: string;
  phone?: string;
}

export interface SettlementExpense {
  id: number;
  title: string;
  amount: number;
  paid_by: number;
  payer_name: string;
  created_at: string | Date;
}

export interface ParticipationPaymentItem {
  id: number;
  tour_id: number;
  from_user_id: number;
  to_user_id: number;
  from_name: string;
  to_name: string;
  amount: number;
  note: string | null;
  created_at: string | Date;
}

export interface ParticipantBalance {
  user_id: number;
  name: string;
  motor_type: string;
  phone?: string;
  paid: number; // total talangan pengeluaran
  contribution_paid: number; // total bayar partisipasi
  contribution_received: number; // total diterima dari bayar partisipasi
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
  total_contributions: number;
  participant_count: number;
  per_person_share: number;
  balances: ParticipantBalance[];
  transfers: SettlementTransfer[];
}

export function calculateSettlement(
  participants: SettlementParticipant[],
  expenseList: SettlementExpense[],
  contributions: ParticipationPaymentItem[] = []
): SettlementSummary {
  const totalAmount = expenseList.reduce((sum, item) => sum + item.amount, 0);
  const totalContributions = contributions.reduce(
    (sum, item) => sum + item.amount,
    0
  );
  const participantCount = participants.length;
  const exactShare = participantCount > 0 ? totalAmount / participantCount : 0;
  const perPersonShare = participantCount > 0 ? Math.ceil(exactShare) : 0;

  const paidMap = new Map<number, number>();
  for (const exp of expenseList) {
    paidMap.set(exp.paid_by, (paidMap.get(exp.paid_by) ?? 0) + exp.amount);
  }

  const contribPaidMap = new Map<number, number>();
  const contribReceivedMap = new Map<number, number>();
  for (const pay of contributions) {
    contribPaidMap.set(
      pay.from_user_id,
      (contribPaidMap.get(pay.from_user_id) ?? 0) + pay.amount
    );
    contribReceivedMap.set(
      pay.to_user_id,
      (contribReceivedMap.get(pay.to_user_id) ?? 0) + pay.amount
    );
  }

  const balances: ParticipantBalance[] = participants.map((participant) => {
    const paid = paidMap.get(participant.user_id) ?? 0;
    const contributionPaid = contribPaidMap.get(participant.user_id) ?? 0;
    const contributionReceived = contribReceivedMap.get(participant.user_id) ?? 0;
    const effectivePaid = paid + contributionPaid - contributionReceived;
    const net = Math.round(effectivePaid - exactShare);
    return {
      user_id: participant.user_id,
      name: participant.name,
      motor_type: participant.motor_type,
      phone: participant.phone,
      paid,
      contribution_paid: contributionPaid,
      contribution_received: contributionReceived,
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
    total_contributions: totalContributions,
    participant_count: participantCount,
    per_person_share: perPersonShare,
    balances,
    transfers,
  };
}

export function buildExpenseWhatsAppText(
  tour: { title: string; tour_code: string; destination: string; date: string | Date },
  summary: SettlementSummary,
  expenseList: SettlementExpense[],
  contributions: ParticipationPaymentItem[] = []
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
    lines.push("", "*Rincian Pengeluaran:*");
    for (const item of expenseList) {
      lines.push(`- ${item.title}: ${formatRupiah(item.amount)} (talangan ${item.payer_name})`);
    }
  }

  if (contributions.length > 0) {
    lines.push("", "*Riwayat Bayar Partisipasi:*");
    for (const pay of contributions) {
      lines.push(
        `- ${pay.from_name} -> ${pay.to_name}: ${formatRupiah(pay.amount)}${
          pay.note ? ` (${pay.note})` : ""
        }`
      );
    }
  }

  if (summary.transfers.length > 0) {
    lines.push("", "*Sisa Pelunasan (Siapa Bayar Siapa):*");
    for (const tr of summary.transfers) {
      lines.push(`- ${tr.from_name} -> ${tr.to_name}: ${formatRupiah(tr.amount)}`);
    }
  } else if (summary.total_amount > 0) {
    lines.push("", "Semua patungan sudah lunas / impas.");
  }

  lines.push("", "Dikirim dari Ludo Touring (https://ludo-touring.vercel.app)");
  return lines.join("\n");
}

export function buildMemberWhatsAppText(params: {
  tour: { title: string; tour_code: string; destination: string; date: string | Date };
  member: ParticipantBalance;
  summary: SettlementSummary;
  memberExpenses: SettlementExpense[];
  memberPayments: ParticipationPaymentItem[];
}): string {
  const { tour, member, summary, memberExpenses, memberPayments } = params;
  const statusLine =
    member.net < -1
      ? `Sisa Kurang Bayar: *${formatRupiah(Math.abs(member.net))}*`
      : member.net > 1
      ? `Kelebihan Talangan (Akan Diterima): *${formatRupiah(member.net)}*`
      : `Status Patungan: *LUNAS / IMPAS*`;

  const lines: string[] = [
    `*RINCIAN PATUNGAN RIDER — LUDO TOURING*`,
    `Halo *${member.name}* (${member.motor_type}),`,
    `Touring: ${tour.title} (${tour.tour_code})`,
    `Tujuan: ${tour.destination}`,
    `Tanggal: ${formatDateTimeID(tour.date)}`,
    ``,
    `Total Biaya Rombongan: ${formatRupiah(summary.total_amount)} (${summary.participant_count} rider)`,
    `Jatah Patungan Rata: ${formatRupiah(member.share)}`,
    `Total Talangan Anda: ${formatRupiah(member.paid)}`,
    `Sudah Bayar Partisipasi: ${formatRupiah(member.contribution_paid)}`,
    statusLine,
  ];

  if (memberExpenses.length > 0) {
    lines.push("", "*Catatan Pengeluaran Anda:*");
    for (const exp of memberExpenses) {
      lines.push(`- ${exp.title}: ${formatRupiah(exp.amount)}`);
    }
  }

  if (memberPayments.length > 0) {
    lines.push("", "*Pembayaran Partisipasi Anda:*");
    for (const pay of memberPayments) {
      lines.push(`- Ke ${pay.to_name}: ${formatRupiah(pay.amount)}`);
    }
  }

  lines.push("", "Terima kasih! Cek detail di https://ludo-touring.vercel.app");
  return lines.join("\n");
}

export interface PersonalExpenseItem {
  id: number;
  tour_id: number;
  user_id: number;
  member_name: string;
  member_phone: string;
  member_motor: string;
  title: string;
  amount: number;
  created_by: number;
  created_by_name: string;
  created_at: string | Date;
  updated_at: string | Date;
}

export function buildPersonalExpenseWhatsAppText(params: {
  tour: { title: string; tour_code: string; destination: string; date: string | Date };
  memberName: string;
  memberMotor: string;
  items: PersonalExpenseItem[];
}): string {
  const { tour, memberName, memberMotor, items } = params;
  const total = items.reduce((acc, item) => acc + item.amount, 0);
  const lines: string[] = [
    `*CATATAN PENGELUARAN PRIBADI — LUDO TOURING*`,
    `Member: *${memberName}* (${memberMotor})`,
    `Touring: ${tour.title} (${tour.tour_code})`,
    `Tujuan: ${tour.destination}`,
    `Tanggal: ${formatDateTimeID(tour.date)}`,
    ``,
    `*Daftar Pengeluaran Pribadi:*`,
  ];

  for (const item of items) {
    lines.push(`- ${item.title}: *${formatRupiah(item.amount)}*`);
  }

  lines.push(``, `Total Pengeluaran Pribadi: *${formatRupiah(total)}*`);
  lines.push(`Dikirim dari Ludo Touring (https://ludo-touring.vercel.app)`);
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
