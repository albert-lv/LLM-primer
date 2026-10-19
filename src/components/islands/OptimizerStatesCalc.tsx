import { useMemo, useState } from 'react';
import './island.css';

type Lang = 'zh' | 'en';

const labels: Record<string, { zh: string; en: string }> = {
  title: { zh: '优化器状态内存计算器', en: 'Optimizer State Memory Calculator' },
  params: { zh: '模型参数（十亿）', en: 'Model parameters (billions)' },
  optimizer: { zh: '优化器', en: 'Optimizer' },
  precision: { zh: '主权重精度', en: 'Master weight precision' },
  worldSize: { zh: '数据并行组大小（ZeRO 分片）', en: 'Data-parallel group size (ZeRO shard)' },
  perGpu: { zh: '每卡优化器相关内存', en: 'Optimizer-related memory per GPU' },
  weights: { zh: '主权重', en: 'Master weights' },
  grads: { zh: '梯度', en: 'Gradients' },
  states: { zh: '优化器状态', en: 'Optimizer states' },
  total: { zh: '合计（不含激活值）', en: 'Total (excl. activations)' },
  breakdown: { zh: '内存构成（GB / 卡）', en: 'Memory breakdown (GB / GPU)' },
  noShard: { zh: '（1 = 不分片）', en: '(1 = no sharding)' },
  muonNote: { zh: 'Muon：状态只有一份动量，无逐参数二阶矩', en: 'Muon: one momentum buffer, no per-param second moment' },
  adamwNote: { zh: 'AdamW：一阶矩 m + 二阶矩 v', en: 'AdamW: first moment m + second moment v' },
  adafactorNote: { zh: 'Adafactor：二阶矩按低秩分解，约为 1/(min(m,n))', en: 'Adafactor: second moment factorized, ~1/min(m,n) of full' },
  eightBitNote: { zh: '8-bit AdamW：两个矩都量化到 1 字节', en: '8-bit AdamW: both moments quantized to 1 byte' },
  hint: { zh: '估算假设：混合精度训练（BF16 权重副本 + 梯度），数值为近似值，忽略分片元数据与对齐开销。', en: 'Assumes mixed precision (BF16 weight copy + gradients). Numbers are approximate, ignoring sharding metadata and alignment overhead.' },
};

const OPTS = ['AdamW', '8-bit AdamW', 'Adafactor', 'Muon'] as const;
type OptKey = (typeof OPTS)[number];

// bytes per param: master weight + bf16 copy + grad + optimizer states
function bytesPerParam(opt: OptKey, masterFp32: boolean): { master: number; copy: number; grad: number; state: number } {
  const master = masterFp32 ? 4 : 2;
  const copy = 2;
  const grad = 2;
  const state = opt === 'AdamW' ? 8 : opt === '8-bit AdamW' ? 2 : opt === 'Adafactor' ? 4.25 : 4;
  return { master, copy, grad, state };
}

export default function OptimizerStatesCalc({ lang = 'zh' }: { lang?: Lang }) {
  const t = (k: keyof typeof labels) => labels[k][lang];
  const [paramsB, setParamsB] = useState(70);
  const [opt, setOpt] = useState<OptKey>('AdamW');
  const [masterFp32, setMasterFp32] = useState(true);
  const [worldSize, setWorldSize] = useState(1);

  const calc = useMemo(() => {
    const n = paramsB * 1e9;
    const b = bytesPerParam(opt, masterFp32);
    const ws = Math.max(1, Math.floor(worldSize));
    const shard = (x: number) => x / ws;
    const weightsGb = (shard(b.master * n) + b.copy * n) / 1e9;
    const gradsGb = shard(b.grad * n) / 1e9;
    const statesGb = shard(b.state * n) / 1e9;
    return { weightsGb, gradsGb, statesGb, total: weightsGb + gradsGb + statesGb };
  }, [paramsB, opt, masterFp32, worldSize]);

  const noteKey = opt === 'Muon' ? 'muonNote' : opt === 'Adafactor' ? 'adafactorNote' : opt.startsWith('8-bit') ? 'eightBitNote' : 'adamwNote';

  const maxTotal = 400; // normalization bar
  const bar = (v: number) => `${Math.min(100, (v / Math.max(maxTotal, calc.total)) * 100)}%`;

  return (
    <section className="island-card" aria-label={t('title')}>
      <p className="control-label">{t('title')}</p>
      <div className="controls-grid">
        <label>
          {t('params')} <strong>{paramsB}B</strong>
          <input type="range" min="1" max="1000" step="1" value={paramsB} onChange={(e) => setParamsB(Number(e.target.value))} />
        </label>
        <label>
          {t('worldSize')} <strong>{Math.max(1, Math.floor(worldSize))}</strong> {worldSize === 1 && <span className="hint">{t('noShard')}</span>}
          <input type="range" min="1" max="1024" step="1" value={worldSize} onChange={(e) => setWorldSize(Number(e.target.value))} />
        </label>
        <label>
          {t('optimizer')}
          <select value={opt} onChange={(e) => setOpt(e.target.value as OptKey)} style={{ padding: '0.4rem', borderRadius: '0.5rem', background: 'var(--sl-color-bg)', color: 'var(--sl-color-white)', border: '1px solid var(--sl-color-gray-5)' }}>
            {OPTS.map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>
        </label>
        <label>
          {t('precision')}
          <select value={masterFp32 ? 'fp32' : 'bf16'} onChange={(e) => setMasterFp32(e.target.value === 'fp32')} style={{ padding: '0.4rem', borderRadius: '0.5rem', background: 'var(--sl-color-bg)', color: 'var(--sl-color-white)', border: '1px solid var(--sl-color-gray-5)' }}>
            <option value="fp32">FP32 ({lang === 'zh' ? '更稳' : 'safer'})</option>
            <option value="bf16">BF16 ({lang === 'zh' ? '更省' : 'leaner'})</option>
          </select>
        </label>
      </div>

      <div className="metrics">
        <span className="token-pill">{t('weights')}: <strong>{calc.weightsGb.toFixed(1)} GB</strong></span>
        <span className="token-pill">{t('grads')}: <strong>{calc.gradsGb.toFixed(1)} GB</strong></span>
        <span className="token-pill">{t('states')}: <strong>{calc.statesGb.toFixed(1)} GB</strong></span>
        <span className="token-pill">{t('total')}: <strong>{calc.total.toFixed(1)} GB</strong></span>
      </div>

      <p className="control-label" style={{ marginTop: '0.5rem' }}>{t('breakdown')}</p>
      <div className="bars">
        <div className="bar-row">
          <span>{t('weights')}</span>
          <div className="bar-track"><div className="bar-fill" style={{ width: bar(calc.weightsGb), background: 'var(--sl-color-accent-high)' }} /></div>
          <span>{calc.weightsGb.toFixed(1)}</span>
        </div>
        <div className="bar-row">
          <span>{t('grads')}</span>
          <div className="bar-track"><div className="bar-fill" style={{ width: bar(calc.gradsGb), background: 'var(--sl-color-accent)' }} /></div>
          <span>{calc.gradsGb.toFixed(1)}</span>
        </div>
        <div className="bar-row">
          <span>{t('states')}</span>
          <div className="bar-track"><div className="bar-fill" style={{ width: bar(calc.statesGb), background: 'var(--sl-color-accent-low)' }} /></div>
          <span>{calc.statesGb.toFixed(1)}</span>
        </div>
      </div>
      <p className="hint" style={{ marginTop: '0.5rem' }}>{t(noteKey)} · {t('hint')}</p>
    </section>
  );
}
