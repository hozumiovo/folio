export const subscriptionKinds = ['领域', '方向', '关键词', '期刊'] as const;
export interface Subscription { id: string; kind: typeof subscriptionKinds[number]; query: string }

export const researchDirections = [
  { group: '计算机与数据科学', label: '人工智能与机器学习', search: 'machine learning', category: 'cs.LG' },
  { group: '计算机与数据科学', label: '计算机视觉', search: 'computer vision', category: 'cs.CV' },
  { group: '计算机与数据科学', label: '自然语言处理', search: 'natural language processing', category: 'cs.CL' },
  { group: '数学与科学计算', label: '物理信息神经网络（PINN）', search: 'physics-informed neural networks' },
  { group: '数学与科学计算', label: '数值分析与仿真', search: 'numerical analysis', category: 'math.NA' },
  { group: '数学与科学计算', label: '统计与数据分析', search: 'statistical methodology', category: 'stat.ME' },
  { group: '物理、地球与空间科学', label: '天文与行星科学', search: 'planetary science', category: 'astro-ph.EP' },
  { group: '物理、地球与空间科学', label: '遥感与地球观测', search: 'remote sensing' },
  { group: '物理、地球与空间科学', label: '气候与环境科学', search: 'climate science' },
  { group: '工程与材料', label: '机械工程与流体力学', search: 'fluid mechanics', category: 'physics.flu-dyn' },
  { group: '工程与材料', label: '自动化与机器人', search: 'robotics', category: 'cs.RO' },
  { group: '工程与材料', label: '材料科学', search: 'materials science', category: 'cond-mat.mtrl-sci' },
  { group: '生命科学与医学', label: '生物信息学', search: 'bioinformatics' },
  { group: '生命科学与医学', label: '医学影像', search: 'medical imaging' },
  { group: '经济与社会科学', label: '经济学与计量分析', search: 'econometrics', category: 'econ.EM' },
  { group: '经济与社会科学', label: '教育与学习科学', search: 'learning sciences' },
];

export const journals = [
  { title: 'Icarus', issn: '0019-1035' },
  { title: 'Journal of Computational Physics', issn: '0021-9991' },
  { title: 'Computer Methods in Applied Mechanics and Engineering', issn: '0045-7825' },
  { title: 'Computer Physics Communications', issn: '0010-4655' },
  { title: 'IEEE Transactions on Pattern Analysis and Machine Intelligence', issn: '0162-8828' },
  { title: 'Remote Sensing of Environment', issn: '0034-4257' },
  { title: 'Nature Communications', issn: '2041-1723' },
  { title: 'Scientific Reports', issn: '2045-2322' },
];

export function normalizeIssn(value: string) {
  const digits = value.trim().toUpperCase().replace('-', '');
  if (!/^\d{7}[\dX]$/.test(digits)) return undefined;
  const total = [...digits].reduce((sum, digit, index) => sum + (digit === 'X' ? 10 : Number(digit)) * (8 - index), 0);
  return total % 11 === 0 ? `${digits.slice(0, 4)}-${digits.slice(4)}` : undefined;
}

export function subscriptionName(item: Subscription) {
  return item.kind === '期刊' ? journals.find(journal => journal.issn === item.query)?.title ?? `ISSN ${item.query}` : item.query;
}

export interface FrontierItem {
  id: string;
  title: string;
  authors: string[];
  abstract?: string;
  date: string;
  url: string;
  source: 'arXiv' | 'Crossref';
  doi?: string;
  journal?: string;
  topics: string[];
}
export interface FrontierResult {
  items: FrontierItem[];
  subscriptions: Subscription[];
  saved: string[];
  updatedAt?: string;
  failures: string[];
  attempted: boolean;
}
