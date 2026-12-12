export function renderEndConfirmation(actionId: string): string {
  return `<div class="finish" data-confirm="${actionId}">
    <span>确认结束本轮行动？</span>
    <span class="spacer"></span>
    <button type="button" class="ghost" data-act="cancel">取消</button>
    <button type="button" class="secondary" data-act="move:${actionId}:focus:done">确认结束</button>
  </div>`;
}
