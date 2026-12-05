<?php
namespace App\Http\Controllers\Api\V1;
use App\Http\Controllers\Controller;
use App\Models\JarBalance;
use App\Models\JarMovement;
use App\Models\JarType;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
class JarController extends Controller
{
    public function types(){return JarType::where('is_active',true)->orderBy('capacity_litres')->get();}
    public function balances(Request $request)
    {
        return JarBalance::with('jarType')->when($request->filled('holder_type'),fn($q)=>$q->where('holder_type',$request->string('holder_type')))
            ->when($request->filled('holder_id'),fn($q)=>$q->where('holder_id',$request->integer('holder_id')))
            ->when($request->filled('condition'),fn($q)=>$q->where('condition',$request->string('condition')))
            ->orderBy('holder_type')->paginate(min((int)$request->input('per_page',50),200));
    }
    public function movements(Request $request)
    {
        return JarMovement::with('jarType')->orderByDesc('id')->paginate(min((int)$request->input('per_page',30),100));
    }
    public function transfer(Request $request)
    {
        $data=$request->validate([
            'jar_type_id'=>['required','exists:jar_types,id'],'from_holder_type'=>['required','in:warehouse,vehicle,customer,user,supplier'],
            'from_holder_id'=>['nullable','integer','min:1'],'to_holder_type'=>['required','in:warehouse,vehicle,customer,user,supplier'],
            'to_holder_id'=>['nullable','integer','min:1'],'condition'=>['required','in:filled,empty,damaged,lost'],
            'quantity'=>['required','integer','min:1'],'reason'=>['nullable','string','max:80'],
            'reference_type'=>['nullable','string','max:60'],'reference_id'=>['nullable','integer'],
        ]);
        if($data['from_holder_type']===$data['to_holder_type'] && ($data['from_holder_id']??null)===($data['to_holder_id']??null))throw ValidationException::withMessages(['to_holder_id'=>['Source and destination must be different.']]);
        foreach(['from','to'] as $side){
            if(in_array($data[$side.'_holder_type'],['customer','user','vehicle','supplier'],true) && empty($data[$side.'_holder_id']))throw ValidationException::withMessages([$side.'_holder_id'=>['A holder ID is required for this holder type.']]);
            if($data[$side.'_holder_type']==='warehouse' && !empty($data[$side.'_holder_id']))throw ValidationException::withMessages([$side.'_holder_id'=>['Warehouse holder ID must be empty; use the warehouse key.']]);
        }
        $data['from_holder_key']=$data['from_holder_type'].':'.($data['from_holder_id']??'main');
        $data['to_holder_key']=$data['to_holder_type'].':'.($data['to_holder_id']??'main');
        $movement=DB::transaction(function()use($data,$request){
            $source=JarBalance::where('jar_type_id',$data['jar_type_id'])->where('holder_key',$data['from_holder_key'])->where('condition',$data['condition'])->lockForUpdate()->first();
            if(!$source || $source->quantity<$data['quantity'])throw ValidationException::withMessages(['quantity'=>['Insufficient jars at the source holder.']]);
            $source->decrement('quantity',$data['quantity']);
            $destination=JarBalance::where('jar_type_id',$data['jar_type_id'])->where('holder_key',$data['to_holder_key'])->where('condition',$data['condition'])->lockForUpdate()->first();
            if(!$destination){
                $destination=JarBalance::create(['jar_type_id'=>$data['jar_type_id'],'holder_type'=>$data['to_holder_type'],'holder_id'=>$data['to_holder_id']??null,'holder_key'=>$data['to_holder_key'],'condition'=>$data['condition'],'quantity'=>0]);
            }
            $destination->increment('quantity',$data['quantity']);
            return JarMovement::create([
                'movement_number'=>'JAR-'.Str::uuid(),'jar_type_id'=>$data['jar_type_id'],
                'from_holder_type'=>$data['from_holder_type'],'from_holder_id'=>$data['from_holder_id']??null,'from_holder_key'=>$data['from_holder_key'],
                'to_holder_type'=>$data['to_holder_type'],'to_holder_id'=>$data['to_holder_id']??null,'to_holder_key'=>$data['to_holder_key'],
                'condition'=>$data['condition'],'quantity'=>$data['quantity'],'reason'=>$data['reason']??null,
                'reference_type'=>$data['reference_type']??null,'reference_id'=>$data['reference_id']??null,
                'created_by'=>$request->user()->id,'occurred_at'=>now(),
            ]);
        });
        return response()->json($movement->load('jarType'),201);
    }
}