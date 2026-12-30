// Small pieces shared by the group and section drawers.
export const Item = ({ term, children }) => <><dt>{term}</dt><dd>{children}</dd></>

export function Ids({ ids, onSelect }) {
  const list = <ul>{ids.map((i) => <li key={i}><button type="button" className="token-link" onClick={() => onSelect(i)}>{i}</button></li>)}</ul>
  return ids.length <= 8 ? list : <details><summary>{ids.length} tokens</summary>{list}</details>
}
