import { useEffect, useState } from "react";
import { Container } from "../core/di/Container";
import { TextureMeta, TextureService } from "../core/services/TextureService";

export function useTextureList(): TextureMeta[] {
  const service = Container.resolve<TextureService>(TextureService.NAME);
  const [list, setList] = useState<TextureMeta[]>(() => service.list());
  useEffect(() => {
    setList(service.list());
    return service.bus.on<TextureMeta[]>("texture:list", setList);
  }, [service]);
  return list;
}
