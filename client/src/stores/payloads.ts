import { create } from "zustand";
import type { PayloadTypesMap, StagerInfo } from "../api/types";

interface PayloadsState {
  selectedListenerId: string | null;
  setSelectedListenerId: (id: string | null) => void;
  selectedPayloadType: string | null;
  setSelectedPayloadType: (type: string | null) => void;
  payloadTypes: PayloadTypesMap;
  setPayloadTypes: (types: PayloadTypesMap) => void;
  generatedStager: StagerInfo | null;
  setGeneratedStager: (stager: StagerInfo | null) => void;
  loading: boolean;
  setLoading: (loading: boolean) => void;
}

export const usePayloadsStore = create<PayloadsState>((set) => ({
  selectedListenerId: null,
  setSelectedListenerId: (id) => set({ selectedListenerId: id, generatedStager: null }),
  selectedPayloadType: null,
  setSelectedPayloadType: (type) => set({ selectedPayloadType: type, generatedStager: null }),
  payloadTypes: {},
  setPayloadTypes: (types) => set({ payloadTypes: types }),
  generatedStager: null,
  setGeneratedStager: (stager) => set({ generatedStager: stager }),
  loading: false,
  setLoading: (loading) => set({ loading }),
}));
