export type Locale='ar'|'en';
export const tr=(l:Locale,ar:string,en:string)=>l==='ar'?ar:en;
export const href=(path:string,l:Locale)=>`${path}${path.includes('?')?'&':'?'}lang=${l}`;
export const asLocale=(value?:string):Locale=>value==='en'?'en':'ar';
export const labels:Record<string,[string,string]>={
  draft:['مسودة','Draft'],scheduled:['مجدول','Scheduled'],open:['التسجيل مفتوح','Registration open'],full:['اكتمل العدد','Full'],closed:['التسجيل مغلق','Registration closed'],completed:['انتهت الفعالية','Completed'],
  queued:['في قائمة الانتظار','Queued'],accepted:['قبله مزود البريد','Provider accepted'],delivered:['تم التسليم','Delivered'],bounced:['مرتد','Bounced'],failed:['تعذّر الإرسال','Failed'],
  entry:['دخول','Entry'],exit:['خروج','Exit'],both:['الدخول والخروج','Entry and exit'],
  not_found:['هذه الصفحة أو السجل غير متاح.','This page or record is unavailable.'],validation:['راجع القيم المدخلة وحاول مرة أخرى.','Check the entered values and try again.'],
  bad_login:['تعذّر تسجيل الدخول بهذه البيانات.','These credentials could not sign in.'],login_required:['سجّل الدخول للمتابعة.','Sign in to continue.'],forbidden:['ليس لديك إذن لتنفيذ هذا الإجراء.','You do not have permission for this action.'],
  activate_failed:['تعذّر تعيين كلمة المرور. اطلب رابط دعوة أو استعادة جديدًا.','Could not set the password. Request a new invitation or recovery link.'],
  staff_invite_invalid:['الرمز أو الرابط غير صالح، أو انتهت صلاحيته. استخدم أحدث رسالة أو اطلب رسالة إعداد جديدة.','This link or code is invalid or expired. Use the newest email or ask for a new setup email.'],
  staff_invite_unavailable:['إرسال دعوات المنظمين غير مهيأ.','Organizer invitations are unavailable until staff mail is configured.'],
  staff_invite_failed:['تعذّرت دعوة المنظم. تحقّق من البريد وحاول مجددًا.','Could not invite the organizer. Check the address and try again.'],
  staff_is_admin:['هذا الحساب لديه صلاحيات الإدارة بالفعل.','This account already has administrator access.'],
  bad_domain:['استخدم بريدًا جامعيًا مسموحًا لهذه الفعالية.','Use a university email domain allowed for this event.'],bad_student_id:['أدخل الرقم الجامعي بالصيغة المطلوبة.','Enter your student ID in the required format.'],
  invalid_code:['الرمز غير صحيح أو انتهت صلاحيته. اطلب رمزًا جديدًا عند الحاجة.','The code is incorrect or expired. Request a new code if needed.'],rate:['انتظر قليلًا ثم حاول مجددًا.','Wait a few minutes and try again.'],
  registration_conflict:['تعذّر تأكيد التسجيل. استعد تذكرتك إن كنت مسجلًا أو تواصل مع إدارة الفعالية.','Registration could not be confirmed. Recover your ticket if you registered, or contact the event admin.'],
  registration_closed:['لا يمكن التسجيل الآن.','Registration is currently unavailable.'],invalid_ticket:['الرمز غير صالح لهذه الفعالية أو تم إلغاؤه.','This ticket is invalid for this event or has been revoked.'],student_missing:['لا يوجد تسجيل مطابق لهذا الرقم.','No registration matches that exact student ID.'],
  checkpoint_closed:['نقطة التحقق مغلقة أو غير متاحة.','This checkpoint is closed or unavailable.'],entry_required:['يجب تأكيد الدخول أولًا.','Entry must be confirmed first.'],
  stale_check:['انتهت صلاحية التحقق. ابحث عن الطالب وأعد مطابقة هويته.','Lookup expired. Find the student and check their ID again.'],
  unavailable:['تعذّر الوصول إلى الخادم. حاول مجددًا.','Couldn’t reach the server. Try again.'],already:['تم تسجيل هذا الإجراء من قبل.','This action is already recorded.'],
  event_title:['عنوان الفعالية','Event title'],campus:['الحرم الجامعي','Campus'],room:['القاعة','Room'],start_time:['موعد البداية','Start time'],end_time:['موعد النهاية','End time'],domain:['نطاق البريد الجامعي','University email domains'],
  email_sender:['إعداد مرسل البريد الموثّق','Verified email sender configuration'],open_time:['موعد فتح التسجيل','Exact registration opening time'],future_close:['موعد إغلاق مستقبلي','A future closing time'],
  launch_missing:['أكمل الإعدادات المطلوبة أولًا.','Complete the required settings first.'],policy_locked:['تم تثبيت السياسة بعد أول تأكيد حضور.','The first attendance record locked the policy.'],
  slug_taken:['رابط الفعالية مستخدم بالفعل.','This event link is already used.'],slug_locked:['لا يمكن تعديل رابط فعالية منشورة.','A published event link cannot be changed.'],
  event_date:['يجب أن تكون البداية في تاريخ الفعالية.','The start time must be on the event date.'],close_time:['يجب أن يكون الإغلاق بعد الفتح.','Registration closing must follow opening.'],capacity_low:['السعة أقل من عدد التسجيلات المؤكدة.','Capacity is below the confirmed registration count.'],
  id_format:['صيغة الرقم غير صالحة. راجع أمثلة الإعداد.','The student ID format is invalid. Check the setup examples.'],
  bad_artwork:['اختر صورة أفقية PNG أو JPG بعرض 600 بكسل على الأقل وحجم لا يتجاوز 3 ميغابايت.','Choose a landscape PNG or JPG at least 600 pixels wide and up to 3 MB.'],
  name_does_not_fit:['النص لا يتسع في موضعه. عدّل حجم الخط أو الموضع.','Text will not fit legibly. Adjust the size or placement.'],template_missing:['أضف تصميم الشهادة أولًا.','Upload certificate artwork first.'],
  event_in_progress:['أكمل الفعالية بعد موعد انتهائها أولًا.','Complete the event after its scheduled end first.'],review_changed:['تغيّرت القائمة أو الإعدادات. راجعها مرة أخرى.','The list or settings changed. Review them again.'],
  correction_required:['تحتاج هذه الحالة إلى تصحيح من الإدارة.','An admin correction is required.'],recipient_changed:['أعد مراجعة أهلية الطالب وعنوانه واسمه.','Review the student’s eligibility, address, and name.'],
  not_retryable:['لا يمكن إعادة محاولة هذه الرسالة تلقائيًا.','This message cannot be retried automatically.'],reconcile_provider:['راجع سجل مزود البريد قبل أي إعادة إرسال.','Reconcile this job with the provider before resending.'],
  void_exit_first:['ألغ تأكيد الخروج قبل إلغاء الدخول.','Void the exit before voiding the entry.'],bad_csv:['تحقق من أن الملف CSV ويحتوي على عناوين الأعمدة.','Check that the file is a CSV with column headers.'],
  cancel_has_attendance:['ألغِ تأكيد الحضور من «تصحيح الحضور» قبل إلغاء التسجيل.','Void the attendance confirmation under Correct attendance before cancelling this registration.'],
  cancel_has_certificate:['توجد شهادة مرتبطة بهذا التسجيل؛ لذا يتعذّر إلغاؤه.','This registration cannot be cancelled because a certificate is linked to it.'],
  walk_in_checkpoint:['افتح نقطة الدخول في إعدادات الفعالية لإضافة طالب وتأكيد دخوله.','Open the entry checkpoint in Event setup to add and check in a walk-in.'],
  walk_in_existing:['يوجد تسجيل بهذا الرقم الجامعي أو البريد. ابحث عن التسجيل الحالي.','This student ID or email already has a registration. Find the existing registration.'],
  walk_in_unverified:['يجب أن يؤكد الطالب بريده قبل إرسال تذكرة.','The student must verify their email before a ticket can be sent.'],
};
export function display(l:Locale,key:string) { return labels[key]?.[l==='ar'?0:1]||key.replaceAll('_',' '); }
export class ClientError extends Error { constructor(public code:string, public detail?:unknown) {super(code);} }
export async function api<T=Record<string,unknown>>(url:string,body?:unknown):Promise<T> {
  let response:Response;
  try { response=await fetch(url,{cache:'no-store',...(body===undefined?{}:{method:'POST',...(body instanceof FormData?{body}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})})}); }
  catch { throw new ClientError('network'); }
  if(!response.ok) {
    const data=await response.json().catch(()=>({error:'unavailable'}));
    throw new ClientError(data.error||'unavailable',data.detail);
  }
  return response.json();
}
export function errorText(l:Locale,error:unknown) {
  if(error instanceof ClientError) {
    const message=display(l,error.code==='network'?'unavailable':error.code);
    return Array.isArray(error.detail)?`${message} ${error.detail.map(value=>display(l,value)).join(' · ')}`:message;
  }
  return display(l,'unavailable');
}
export function formatWhen(l:Locale,value:string|Date|null|undefined,showTime=true) {
  if(!value) return '';
  const date=new Date(typeof value==='string'&&value.length===10?`${value}T12:00:00+03:00`:value);
  if(Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(l==='ar'?'ar-KW':'en-GB',{timeZone:'Asia/Kuwait',dateStyle:'full',...(showTime?{timeStyle:'short'}:{})}).format(date);
}
