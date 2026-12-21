// Ölçümsüz (EMG'siz) ana kasın, hareketin ölçülmüş ana kasına göre en çok ne kadar parlak görüneceği (k, hareket başına).
// Kural (strain-view.js timingLevel): ölçümsüz kasın parlaklığı her evrede ≤ ölçülmüş ana kasın o anki parlaklığı × k.
// Varsayılan 1 (eşit ya da az). kullanıcı, 2026-12-19: "ondan parlak gözükmesin onla eşit veya daha az gözüksün. verdiğin 3 örnekte
// onlardan %15 daha az parlak görülsün" → bu üç harekette 0,85.
export const TIMING_RATIO = {
  seated_cable_row: 0.85, // latissimus %30,1; ölçümsüz rhomboid eskiden 0,60
  machine_chest_press: 0.85, // pektoral %28,5; ölçümsüz triceps eskiden 0,60
  glute_bridge: 0.85, // gluteus maximus %25; ölçümsüz adductor magnus eskiden 0,60
};
