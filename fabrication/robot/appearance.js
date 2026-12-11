import {bindDetails} from '../details.js?v=20';
import {inspectionView} from '../station-ui.js?v=20';

// The stand supplies its own desk and floor. The lid's dark bench core
// shares its mesh with the graphite keys and rear panel: keep only the
// components above the original 40 mm bench, before applying robot poses.
export function instrumentAppearance(root, item) {
  root.traverse(o => {
    if (!o.isMesh) return;
    if (item.hide.includes(o.material.name)) o.visible = false;
    if (item.id !== 'lid' || o.name !== 'base__graphite') return;
    const g = o.geometry, index = g.index, pos = g.attributes.position, kept = [];
    for (let i = 0; i < index.count; i += 3) {
      const k = index.getX(i);
      if (o.position.y + o.scale.y * pos.getY(k) > .04)
        kept.push(k, index.getX(i+1), index.getX(i+2));
    }
    g.setIndex(kept);
  });
  // GLB and robot poses are both Y-up here. The liquid's flow points
  // still use MuJoCo's Z-up coordinates.
  const image=inspectionView(document.querySelector('.viewport'),item.appearance.microscope);
  const refresh=bindDetails(root,item.appearance,true);
  if(!image)return refresh;
  Object.assign(image.canvas.style,{position:'absolute',right:'8px',top:'64px',
                                   width:'min(26%,240px)',height:'auto',zIndex:'2'});
  return (liquid,dispense,temperatures,station)=>{
    refresh(liquid,dispense,temperatures,station);
    image.draw(station?.scope);
  };
}
