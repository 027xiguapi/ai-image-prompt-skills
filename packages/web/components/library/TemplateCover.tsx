/**
 * 模板卡封面：模板本身是一段提示词，没有自己的图。
 * 之前借「同类案例样张」当封面，列表里会出现和某条案例一模一样的图，看着像重复条目；
 * 改成用编号 + 结构 / 光影 / 配色做的文字封面，样张只在模板详情里当参考。
 */
export function TemplateCover({
  code,
  title,
  structure,
  light,
  palette,
}: {
  code: string;
  title?: string;
  structure?: string;
  light?: string;
  palette?: string;
}) {
  const text = `${palette ?? ""}`;
  const tone = /冷|蓝|青/.test(text) ? "cool" : /黑白|中性|灰|极简/.test(text) ? "mono" : "warm";
  const lines = [structure, light].filter(Boolean).join(" · ");
  return (
    <div className={`tplcover ${tone}`}>
      <span className="tplcode">{code}</span>
      <span className="tplname">{title || code}</span>
      {lines && <span className="tplmeta">{lines}</span>}
      {palette && <span className="tplpal">{palette}</span>}
      <span className="tplbadge">提示词模板</span>
    </div>
  );
}
