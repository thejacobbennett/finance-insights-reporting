import type { StepStatus } from '@/services/planning/workflow';

/** Colours of a workflow step's number by status (stepper and Home). */
export const STATUS_DOT: Record<StepStatus, string> = {
  'not-started': 'bg-white border-gray-300 text-gray-500',
  'in-progress': 'bg-[#FFF4D6] border-[#E0B400] text-[#8A5A00]',
  submitted: 'bg-[#E8F0FA] border-[#1F4E8A] text-[#1F4E8A]',
  approved: 'bg-[#1F7A4D] border-[#1F7A4D] text-white',
};
