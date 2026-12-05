<?php
namespace App\Http\Controllers\Api\V1;
use App\Http\Controllers\Controller;
use App\Http\Resources\CustomerResource;
use App\Models\Customer;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
class CustomerController extends Controller
{
    public function index(Request $request)
    {
        $query=Customer::query()->with('addresses')->when($request->filled('search'),function($q) use ($request){
            $term='%'.$request->string('search')->trim().'%';
            $q->where(fn($w)=>$w->where('name','like',$term)->orWhere('phone','like',$term)->orWhere('whatsapp_phone','like',$term)->orWhere('code','like',$term));
        })->when($request->filled('status'),fn($q)=>$q->where('status',$request->string('status')));
        return CustomerResource::collection($query->orderByDesc('id')->paginate(min((int)$request->input('per_page',20),100)));
    }
    public function store(Request $request)
    {
        $data=$request->validate([
            'name'=>['required','string','max:160'],'customer_type'=>['sometimes','in:individual,business'],
            'phone'=>['required','string','max:20'],'whatsapp_phone'=>['nullable','string','max:20'],
            'email'=>['nullable','email','max:255'],'gstin'=>['nullable','string','size:15'],
            'status'=>['sometimes','in:active,inactive,blocked'],'notes'=>['nullable','string'],
            'addresses'=>['sometimes','array'],'addresses.*.label'=>['nullable','string','max:60'],
            'addresses.*.contact_name'=>['nullable','string','max:120'],'addresses.*.phone'=>['nullable','string','max:20'],
            'addresses.*.address_line1'=>['required_with:addresses','string','max:255'],
            'addresses.*.address_line2'=>['nullable','string','max:255'],'addresses.*.landmark'=>['nullable','string','max:160'],
            'addresses.*.area'=>['nullable','string','max:120'],'addresses.*.city'=>['nullable','string','max:100'],
            'addresses.*.district'=>['nullable','string','max:100'],'addresses.*.state'=>['nullable','string','max:100'],
            'addresses.*.postal_code'=>['nullable','string','max:12'],'addresses.*.latitude'=>['nullable','numeric','between:-90,90'],
            'addresses.*.longitude'=>['nullable','numeric','between:-180,180'],'addresses.*.is_default'=>['sometimes','boolean'],
            'addresses.*.delivery_instructions'=>['nullable','string'],
        ]);
        $customer=DB::transaction(function() use ($data){
            $addresses=$data['addresses']??[]; unset($data['addresses']);
            $customer=Customer::create($data+['code'=>'CUS-TMP-'.Str::upper(Str::random(8))]);
            $customer->update(['code'=>'CUS-'.str_pad((string)$customer->id,6,'0',STR_PAD_LEFT)]);
            if($addresses) $customer->addresses()->createMany($addresses);
            return $customer->load('addresses');
        });
        return (new CustomerResource($customer))->response()->setStatusCode(201);
    }
    public function show(Customer $customer): CustomerResource
    {
        return new CustomerResource($customer->load('addresses'));
    }
    public function update(Request $request, Customer $customer): CustomerResource
    {
        $data=$request->validate([
            'name'=>['sometimes','required','string','max:160'],'customer_type'=>['sometimes','in:individual,business'],
            'phone'=>['sometimes','required','string','max:20'],'whatsapp_phone'=>['nullable','string','max:20'],
            'email'=>['nullable','email','max:255'],'gstin'=>['nullable','string','size:15'],
            'status'=>['sometimes','in:active,inactive,blocked'],'notes'=>['nullable','string'],
        ]);
        $customer->update($data);
        return new CustomerResource($customer->refresh()->load('addresses'));
    }
}