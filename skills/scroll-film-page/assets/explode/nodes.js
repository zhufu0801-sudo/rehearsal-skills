// 模型里的每一块，按固定的顺序编号。从设计软件导出的块常常没有名字，或者几块同名，就用 '#12' 这样的编号来指。
// page.js 和 scripts/parts.cjs 用同一份，图上的编号才和 config.js 里的对得上。
export function listNodes({ scene, parser }) {
  const list = [];
  scene.traverse((object) => {
    const from = parser.associations.get(object);
    if (from?.nodes === undefined) return; // 一块有几种材质时会读成一组网格，里面的不单独算
    const name = object.userData.name || parser.json.meshes?.[from.meshes]?.name || '';
    list.push({ id: `#${list.length}`, name, object });
  });
  return list;
}
