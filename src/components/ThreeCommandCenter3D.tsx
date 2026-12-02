import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

interface ThreeCommandCenter3DProps {
  onSelectDest: (id: string) => void;
}

const NODE_CARDS = [
  { id: 'home_editor', label: 'Home Page Editor', tag: 'VISUAL BUILDER', color: 0xdc143c, pos: [0, 1.25, 0] },
  { id: 'player_management', label: 'Player Management', tag: 'ROSTER', color: 0x303030, pos: [-2.3, 0.1, 1] },
  { id: 'player_requests', label: 'Player Requests', tag: 'QUEUE', color: 0x303030, pos: [2.3, 0.1, 1] },
  { id: 'guild_level', label: 'Guild Level', tag: 'WEEKLY', color: 0x303030, pos: [-1.3, -1.2, -0.8] },
  { id: 'groq_chat', label: 'Groq AI Chat', tag: 'GPT-OSS-120B', color: 0xdc143c, pos: [1.3, -1.2, -0.8] },
  { id: 'maintenance_mode', label: 'Maintenance Mode', tag: 'STATUS', color: 0x3a3a3a, pos: [0, -0.1, -2.1] },
];

export function ThreeCommandCenter3D({ onSelectDest }: ThreeCommandCenter3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  });
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || reducedMotion) return;

    let renderer: THREE.WebGLRenderer | null = null;
    let animationFrameId = 0;

    try {
      const width = container.clientWidth || 600;
      const height = container.clientHeight || 340;
      const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#141416');

      const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 1000);
      camera.position.set(0, 1.8, isMobile ? 8.2 : 6.8);
      camera.lookAt(0, 0, 0);

      renderer = new THREE.WebGLRenderer({ antialias: !isMobile, alpha: true, powerPreference: 'low-power' });
      renderer.setSize(width, height);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2));
      container.appendChild(renderer.domElement);

      const ambientLight = new THREE.AmbientLight(0xffffff, 0.85);
      scene.add(ambientLight);

      const pointLight = new THREE.PointLight(0xdc143c, 3.2, 50);
      pointLight.position.set(0, 5, 3);
      scene.add(pointLight);

      const rimLight = new THREE.DirectionalLight(0xffffff, 0.7);
      rimLight.position.set(-4, 3, 5);
      scene.add(rimLight);

      const nodesGroup = new THREE.Group();
      scene.add(nodesGroup);

      const meshes: { mesh: THREE.Mesh; id: string }[] = [];
      NODE_CARDS.forEach((item) => {
        const geometry = new THREE.BoxGeometry(1.15, 1.15, 0.32);
        const material = new THREE.MeshStandardMaterial({
          color: item.color,
          metalness: 0.75,
          roughness: 0.25,
          emissive: item.color === 0xdc143c ? 0x5a0618 : 0x111113,
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(item.pos[0], item.pos[1], item.pos[2]);
        nodesGroup.add(mesh);
        meshes.push({ mesh, id: item.id });
      });

      const sphereGeo = new THREE.IcosahedronGeometry(1.55, 1);
      const sphereMat = new THREE.MeshBasicMaterial({
        color: 0xdc143c,
        wireframe: true,
        transparent: true,
        opacity: 0.28,
      });
      const centerSphere = new THREE.Mesh(sphereGeo, sphereMat);
      scene.add(centerSphere);

      const raycaster = new THREE.Raycaster();
      const mouse = new THREE.Vector2();

      const onClick = (event: MouseEvent) => {
        if (!renderer) return;
        const rect = renderer.domElement.getBoundingClientRect();
        mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

        raycaster.setFromCamera(mouse, camera);
        const intersects = raycaster.intersectObjects(nodesGroup.children);

        if (intersects.length > 0) {
          const hit = meshes.find((m) => m.mesh === intersects[0].object);
          if (hit) {
            onSelectDest(hit.id);
          }
        }
      };

      renderer.domElement.addEventListener('click', onClick);

      const animate = () => {
        animationFrameId = requestAnimationFrame(animate);
        nodesGroup.rotation.y += 0.0045;
        centerSphere.rotation.y -= 0.007;
        centerSphere.rotation.x += 0.0025;
        renderer?.render(scene, camera);
      };
      animate();

      const handleResize = () => {
        if (!container || !renderer) return;
        const w = container.clientWidth || 600;
        const h = container.clientHeight || 340;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      };
      window.addEventListener('resize', handleResize);

      return () => {
        cancelAnimationFrame(animationFrameId);
        window.removeEventListener('resize', handleResize);
        renderer?.domElement.removeEventListener('click', onClick);
        if (renderer?.domElement.parentNode) {
          renderer.domElement.parentNode.removeChild(renderer.domElement);
        }
        renderer?.dispose();
      };
    } catch {
      setWebglUnavailable(true);
      if (renderer?.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
      renderer?.dispose();
      return undefined;
    }
  }, [onSelectDest, reducedMotion]);

  return (
    <div className="space-y-3">
      <div className="relative w-full h-[300px] sm:h-[360px] bg-[#141416] rounded-2xl border border-[#3A3A3A] overflow-hidden flex items-center justify-center shadow-2xl">
        {!reducedMotion && !webglUnavailable ? (
          <div ref={containerRef} className="absolute inset-0 w-full h-full cursor-pointer" />
        ) : (
          <div className="relative z-10 w-full h-full p-5 flex flex-col justify-center items-center gap-4 bg-gradient-to-br from-[#141416] via-[#1B1B1F] to-[#141416]">
            <p className="text-xs font-mono uppercase tracking-widest text-[#A1A1AA]">
              {webglUnavailable ? 'Interactive Command Grid (Static Fallback)' : 'Reduced Motion Command Grid'}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-w-2xl w-full">
              {NODE_CARDS.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => onSelectDest(card.id)}
                  className="p-3.5 rounded-xl bg-[#212125] border border-[#3A3A3A] hover:border-[#DC143C] text-left transition-all cursor-pointer"
                >
                  <div className="text-[10px] font-mono text-[#DC143C]">{card.tag}</div>
                  <div className="text-xs font-semibold text-white mt-1">{card.label}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="absolute top-3 left-3 bg-black/70 backdrop-blur-md px-3 py-1.5 rounded-lg border border-[#3A3A3A] text-[11px] text-white font-mono flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#DC143C] animate-pulse" />
          <span>3D OWNER COMMAND CORE</span>
        </div>

        <button
          type="button"
          onClick={() => setReducedMotion((prev) => !prev)}
          className="absolute top-3 right-3 bg-black/75 backdrop-blur-md px-3 py-1.5 rounded-lg border border-[#3A3A3A] hover:border-[#DC143C] text-[11px] text-[#D4D4D8] hover:text-white font-medium cursor-pointer"
        >
          {reducedMotion ? 'Enable 3D Motion' : 'Reduced Motion'}
        </button>

        {!reducedMotion && !webglUnavailable && (
          <div className="absolute bottom-3 right-3 pointer-events-none bg-black/70 backdrop-blur-md px-3 py-1.5 rounded-lg border border-[#3A3A3A] text-[11px] text-[#A1A1AA]">
            Click 3D nodes or use cards below to open modules
          </div>
        )}
      </div>

      {/* Quick Accessible Command Node Strip (works cleanly on mobile/touch as well) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {NODE_CARDS.map((card) => (
          <button
            key={card.id}
            type="button"
            onClick={() => onSelectDest(card.id)}
            className="p-3 rounded-xl bg-[#252529] border border-[#3A3A3A] hover:border-[#DC143C] hover:-translate-y-0.5 text-left transition-all cursor-pointer"
          >
            <div className="text-[10px] font-mono text-[#DC143C] font-semibold">{card.tag}</div>
            <div className="text-xs font-semibold text-white mt-0.5 truncate">{card.label}</div>
          </button>
        ))}
      </div>
    </div>
  );
}
